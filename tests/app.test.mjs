import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp, normalizePNR, normalizeTrain } from '../app-server.mjs';

const pnrMock = { success: true, data: {
  pnr: '1234567890', train: {number:'12951', name:'Example Express'},
  journey: {source:{name:'MUMBAI CENTRAL',code:'MMCT'}, destination:{name:'NEW DELHI',code:'NDLS'}, date:'20-11-2026'},
  chart: {status:'Not Prepared'}, passengers:[{booking:{status:'WL',details:'WL/18'},current:{status:'RAC',details:'RAC/04'}}]
} };
const trainMock = { success: true, data: {
  trainNo: '12951', trainName: 'Example Express', statusNote:'Departed SAMPLE (ABC)', lastUpdate:'19-Nov-2026 11:02 IST', currentStationCode:'ABC',
  progress:{percent:25}, timeline:[
    {type:'stoppage',status:'passed',stationCode:'SRC',stationName:'Origin',departure:{scheduled:'09:00',actual:'09:10',delay:'00:10'},platform:'1'},
    {type:'stoppage',status:'current',stationCode:'ABC',stationName:'Current Station',arrival:{scheduled:'11:00',actual:'11:13',delay:'00:13'},platform:'2'},
    {type:'stoppage',status:'upcoming',stationCode:'DST',stationName:'Destination',arrival:{scheduled:'13:00'}}
  ]
} };

test('normalize PNR status without exposing passenger identity', () => {
  const result = normalizePNR(pnrMock, '1234567890');
  assert.equal(result.trainNumber, '12951');
  assert.equal(result.chartStatus, 'Not Prepared');
  assert.equal(result.passengers[0].currentStatus, 'RAC/04');
  assert.equal(result.from, 'MUMBAI CENTRAL');
});

test('normalize train: last reported data, station time, delay', () => {
  const result = normalizeTrain(trainMock, '12951', '2026-11-19');
  assert.equal(result.currentStation, 'ABC');
  assert.equal(result.delayMinutes, 13);
  assert.equal(result.progressPercent, 25);
  assert.equal(result.stations[1].status, 'current');
  assert.equal(result.stations[2].status, 'upcoming');
});

async function withServer(options, run) {
  const server = createApp(options);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try { await run(`http://127.0.0.1:${server.address().port}`); }
  finally { await new Promise((resolve, reject) => server.close(err => err ? reject(err) : resolve())); }
}

test('missing API key: health states unavailable; live PNR returns explicit error', async () => {
  await withServer({apiKey:''}, async url => {
    const health = await (await fetch(`${url}/api/health`)).json();
    assert.equal(health.ready, false);
    const response = await fetch(`${url}/api/pnr`, {method:'POST', headers:{'Content-Type':'application/json'},body:JSON.stringify({number:'1234567890'})});
    assert.equal(response.status, 503);
    assert.match((await response.json()).message, /API key/);
  });
});

test('PNR validates input and sends API key only to upstream', async () => {
  let upstreamPath = '';
  let upstreamKey = '';
  const fetchImpl = async (url, opts) => {
    upstreamPath = url; upstreamKey = opts.headers['x-api-key'];
    return new Response(JSON.stringify(pnrMock), {status:200,headers:{'Content-Type':'application/json'}});
  };
  await withServer({apiKey:'test-token',fetchImpl}, async url => {
    const response = await fetch(`${url}/api/pnr`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({number:'1234567890'})});
    assert.equal(response.status, 200);
    assert.equal((await response.json()).data.passengers[0].currentStatus,'RAC/04');
    assert.equal(upstreamPath,'https://api.railkit.in/api/v1/pnr/1234567890');
    assert.equal(upstreamKey,'test-token');
    const bad = await fetch(`${url}/api/pnr`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({number:'123'})});
    assert.equal(bad.status,400);
    const get = await fetch(`${url}/api/pnr?number=1234567890`);
    assert.equal(get.status,405);
  });
});

test('train calls RailKit with DD-MM-YYYY start date in allowed window', async () => {
  let upstreamPath = '';
  const fetchImpl = async url => { upstreamPath=url; return new Response(JSON.stringify(trainMock), {status:200}); };
  await withServer({apiKey:'test-token',fetchImpl}, async url => {
    const date = new Intl.DateTimeFormat('en-CA', {timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
    const result = await fetch(`${url}/api/train?number=12951&date=${date}`);
    assert.equal(result.status, 200);
    const obj = await result.json();
    assert.equal(obj.data.runningStatus, 'Departed SAMPLE (ABC)');
    const [y,m,d] = date.split('-');
    assert.equal(upstreamPath,`https://api.railkit.in/api/v1/trains/12951/live/${d}-${m}-${y}`);
    const future = await fetch(`${url}/api/train?number=12951&date=2099-01-01`);
    assert.equal(future.status,400);
  });
});

test('route, seats, and fare use RailKit SDK with validated station/date inputs', async () => {
  const calls = [];
  const sdkImpl = {
    configure: key => calls.push(['configure', key]),
    stationsByName: async (...args) => {
      calls.push(['stations', ...args]);
      return {success:true,data:{stations:[{code:'NDLS',name:'NEW DELHI'},{code:'DLI',name:'DELHI'}]}};
    },
    searchTrainBetweenStations: async (...args) => {
      calls.push(['route', ...args]);
      return {success:true,data:[{train_no:'12951',train_name:'Example Express',from_stn_name:'NEW DELHI',to_stn_name:'MUMBAI CENTRAL',from_time:'16:55',to_time:'08:35',travel_time:'15:40 hrs'}]};
    },
    getAvailability: async (...args) => {
      calls.push(['seats', ...args]);
      return {success:true,data:{train:{trainNo:'12951',trainName:'Example Express',fromStationName:'NEW DELHI',toStationName:'MUMBAI CENTRAL'},fare:{totalFare:1200},availability:[{date:'20-11-2026',availabilityText:'AVAILABLE 12',prediction:'High'}]}};
    },
    fareLookup: async (...args) => {
      calls.push(['fare', ...args]);
      return {success:true,data:{trainNo:'12951',trainName:'Example Express',from:'NDLS',to:'BCT',class:'3A',baseFare:1000,reservation:40,superfast:45,totalFare:1200}};
    }
  };
  const today = new Intl.DateTimeFormat('en-CA', {timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  const [year, month, day] = today.split('-');
  const sdkDate = `${day}-${month}-${year}`;
  await withServer({apiKey:'test-token',sdkImpl}, async url => {
    const stations = await (await fetch(`${url}/api/stations?q=delhi`)).json();
    assert.deepEqual(stations.data.stations,[{code:'NDLS',name:'NEW DELHI'},{code:'DLI',name:'DELHI'}]);
    assert.deepEqual(calls.find(call => call[0] === 'stations'),['stations','delhi']);
    assert.equal((await fetch(`${url}/api/stations?q=x`)).status,400);

    const route = await (await fetch(`${url}/api/route?from=ndls&to=bct&date=${today}`)).json();
    assert.equal(route.data[0].trainNumber,'12951');
    assert.deepEqual(calls.find(call => call[0] === 'route'),['route','NDLS','BCT',sdkDate]);

    const seats = await (await fetch(`${url}/api/seats?number=12951&from=NDLS&to=BCT&date=${today}&class=3A&quota=GN`)).json();
    assert.equal(seats.data.availability[0].status,'AVAILABLE 12');
    assert.deepEqual(calls.find(call => call[0] === 'seats'),['seats','12951','NDLS','BCT',sdkDate,'3A','GN']);

    const fare = await (await fetch(`${url}/api/fare?number=12951&from=NDLS&to=BCT&date=${today}&class=3A&quota=GN`)).json();
    assert.equal(fare.data.totalFare,1200);
    assert.deepEqual(calls.find(call => call[0] === 'fare'),['fare','12951','NDLS','BCT',sdkDate,'3A','GN']);

    const invalid = await fetch(`${url}/api/seats?number=12951&from=NDLS&to=NDLS&date=${today}&class=3A&quota=GN`);
    assert.equal(invalid.status,400);
  });
});

test('seat lookup returns actual train stops when the requested stations are not served', async () => {
  let trainInfoCalls = 0;
  const sdkImpl = {
    configure() {},
    getAvailability: async () => ({success:false,error:'Unable to process your request'}),
    getTrainInfo: async () => {
      trainInfoCalls += 1;
      return {success:true,data:{route:[
        {stnCode:'ASR',stnName:'AMRITSAR'},
        {stnCode:'NZM',stnName:'HAZRAT NIZAMUDDIN'},
        {stnCode:'BDTS',stnName:'BANDRA TERMINUS'}
      ]}};
    }
  };
  const today = new Intl.DateTimeFormat('en-CA', {timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  await withServer({apiKey:'test-token',sdkImpl}, async url => {
    const request = `${url}/api/seats?number=12904&from=NDLS&to=BCT&date=${today}&class=SL&quota=GN`;
    const first = await fetch(request);
    assert.equal(first.status,409);
    const body = await first.json();
    assert.match(body.message,/नहीं चलती/);
    assert.deepEqual(body.data.stations.map(station => station.code),['ASR','NZM','BDTS']);
    await fetch(request);
    assert.equal(trainInfoCalls,1);
  });
});

test('static site loads and API errors do not leak credentials', async () => {
  await withServer({apiKey:'private-key-123',fetchImpl:async()=>new Response('fail',{status:401})},async url=> {
    const page = await fetch(url);
    assert.equal(page.status,200);
    assert.match(await page.text(),/RailPlus/);

    const apk = await fetch(`${url}/railplus.apk`);
    assert.equal(apk.status, 200);
    assert.equal(apk.headers.get('content-type'), 'application/vnd.android.package-archive');
    assert.match(apk.headers.get('content-disposition') || '', /railplus\.apk/);

    const resp = await fetch(`${url}/api/pnr`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({number:'1234567890'})});
    const body = await resp.text();
    assert.equal(resp.status,502);
    assert.doesNotMatch(body,/private-key-123/);
    assert.equal(resp.headers.get('cache-control'),'private, no-store, max-age=0');
  });
});

test('arithmetic human verification challenge generates and validates server-side', async () => {
  await withServer({}, async url => {
    const chResp = await fetch(`${url}/api/challenge`);
    assert.equal(chResp.status, 200);
    const chData = await chResp.json();
    assert.equal(chData.success, true);
    assert.ok(chData.question);
    assert.ok(chData.token);

    // Compute expected answer from question e.g. "8 + 3" or "10 - 4"
    const [a, op, b] = chData.question.split(' ');
    const ans = op === '+' ? Number(a) + Number(b) : Number(a) - Number(b);

    // Verify correct answer
    const vResp = await fetch(`${url}/api/challenge/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: chData.token, answer: ans })
    });
    assert.equal(vResp.status, 200);
    const vData = await vResp.json();
    assert.equal(vData.verified, true);

    // Verify wrong answer gets rejected
    const badResp = await fetch(`${url}/api/challenge/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: chData.token, answer: ans + 99 })
    });
    assert.equal(badResp.status, 400);
  });
});

test('information-only mode: login and passenger master removed cleanly', async () => {
  await withServer({}, async url => {
    const html = await (await fetch(url)).text();
    assert.match(html, /RailPlus/);
    assert.doesNotMatch(html, /railplus-login-modal/);
    assert.doesNotMatch(html, /passenger-master-modal/);
    assert.doesNotMatch(html, /nav-btn-passengers/);
    assert.doesNotMatch(html, /btn-header-login/);
    assert.doesNotMatch(html, /supabase-auth\.js/);

    assert.equal((await fetch(`${url}/api/auth/login`, { method: 'POST' })).status, 404);
    assert.equal((await fetch(`${url}/api/auth/config`)).status, 404);
    assert.equal((await fetch(`${url}/api/auth/me`)).status, 404);
    assert.equal((await fetch(`${url}/api/user/master/passengers`)).status, 404);
    assert.equal((await fetch(`${url}/privacy.html`)).status, 200);
  });
});

test('modular IRCTC gateway reports integration status and prepares booking assistance', async () => {
  await withServer({}, async url => {
    const statusResp = await fetch(`${url}/api/integration/status`);
    assert.equal(statusResp.status, 200);
    const status = await statusResp.json();
    assert.equal(status.mode, 'BOOKING_ASSISTANCE');

    const assistResp = await fetch(`${url}/api/booking/assist`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        trainNumber: '12951',
        fromCode: 'NDLS',
        toCode: 'MMCT',
        date: '2026-11-25',
        cls: '3A',
        passengers: [{ name: 'Test Traveler', age: 28, gender: 'M', berth: 'Lower' }]
      })
    });
    assert.equal(assistResp.status, 200);
    const assistData = await assistResp.json();
    assert.equal(assistData.mode, 'BOOKING_ASSISTANCE');
    assert.equal(assistData.bookingPayload.trainNumber, '12951');
    assert.equal(assistData.bookingPayload.passengers[0].berth, 'Lower');
  });
});

test('analytics records visitor events, deduplicates spam, and protects admin dashboard with dummy key', async () => {
  const dummyAdminKey = 'dummy-test-admin-key-9876';
  const origCwd = process.cwd();
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'railplus-analytics-test-'));
  let isolatedAnalytics;
  try {
    process.chdir(tmpDir);
    isolatedAnalytics = await import(`../lib/analytics-service.mjs?isolated=${Date.now()}`);
  } finally {
    process.chdir(origCwd);
  }

  try {
    await withServer({ adminApiKey: dummyAdminKey, analytics: isolatedAnalytics }, async url => {
      // 1. Record first pageview
      const track1 = await fetch(`${url}/api/analytics/track`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 16_0 like Mac OS X)' },
        body: JSON.stringify({
          visitorId: 'vis_test_123',
          sessionId: 'sess_1',
          page: '#route',
          device: 'mobile',
          isReturning: false,
          referrer: 'direct'
        })
      });
      assert.equal(track1.status, 200);
      const res1 = await track1.json();
      assert.equal(res1.recorded, true);

      // 2. Duplicate pageview within 3 seconds should be deduplicated
      const trackDup = await fetch(`${url}/api/analytics/track`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          visitorId: 'vis_test_123',
          sessionId: 'sess_1',
          page: '#route',
          device: 'mobile'
        })
      });
      assert.equal(trackDup.status, 200);
      const resDup = await trackDup.json();
      assert.equal(resDup.recorded, false);
      assert.equal(resDup.reason, 'deduplicated');

      // 3. Different page should be recorded
      const track2 = await fetch(`${url}/api/analytics/track`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          visitorId: 'vis_test_123',
          sessionId: 'sess_1',
          page: '#pnr',
          device: 'mobile'
        })
      });
      assert.equal(track2.status, 200);
      assert.equal((await track2.json()).recorded, true);

      // 4. Admin analytics unauthorized access rejected (missing, empty, old default, wrong)
      assert.equal((await fetch(`${url}/api/admin/analytics`)).status, 401);
      assert.equal((await fetch(`${url}/api/admin/analytics`, { headers: { 'x-admin-key': '' } })).status, 401);
      assert.equal((await fetch(`${url}/api/admin/analytics`, { headers: { 'x-admin-key': 'railplus_admin_2026' } })).status, 401);
      assert.equal((await fetch(`${url}/api/admin/analytics`, { headers: { 'x-admin-key': 'wrong_password' } })).status, 401);

      // 5. Admin analytics authorized access succeeded with dummy key via header and query param
      const authHeader = await fetch(`${url}/api/admin/analytics`, {
        headers: { 'x-admin-key': dummyAdminKey }
      });
      assert.equal(authHeader.status, 200);
      const stats = await authHeader.json();
      assert.equal(stats.success, true);
      assert.ok(stats.data.metrics.totalUniqueVisitors >= 1);
      assert.ok(stats.data.metrics.totalPageViews >= 2);
      assert.ok(stats.data.topPages.length > 0);

      const authQuery = await fetch(`${url}/api/admin/analytics?adminKey=${encodeURIComponent(dummyAdminKey)}`);
      assert.equal(authQuery.status, 200);

      // Allow debounced analytics write to flush inside temp dir before cleanup
      await new Promise(resolve => setTimeout(resolve, 1100));
    });
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('admin analytics and clear deny access unless server-side ADMIN_API_KEY is configured and matches', async () => {
  const prevEnvKey = process.env.ADMIN_API_KEY;
  let clearCalls = 0;
  let summaryCalls = 0;
  const isolatedAnalytics = {
    recordEvent: () => ({ recorded: true }),
    getAnalyticsSummary: () => {
      summaryCalls += 1;
      return { success: true, data: { metrics: { totalUniqueVisitors: 1, totalPageViews: 1 }, topPages: [] } };
    },
    clearAnalyticsData: () => {
      clearCalls += 1;
      return { success: true, message: 'All analytics events cleared.' };
    }
  };

  try {
    // 1. Missing process.env.ADMIN_API_KEY: deny all admin requests including legacy default key, while public analytics collection still works
    delete process.env.ADMIN_API_KEY;
    await withServer({ analytics: isolatedAnalytics }, async url => {
      const publicTrack = await fetch(`${url}/api/analytics/track`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ visitorId: 'vis_pub_1', sessionId: 's1', page: '#pnr', device: 'desktop' })
      });
      assert.equal(publicTrack.status, 200);
      assert.equal((await publicTrack.json()).recorded, true);

      for (const headers of [{}, { 'x-admin-key': '' }, { 'x-admin-key': 'railplus_admin_2026' }]) {
        assert.equal((await fetch(`${url}/api/admin/analytics`, { headers })).status, 401);
        assert.equal((await fetch(`${url}/api/admin/analytics/clear`, { method: 'POST', headers })).status, 401);
      }
      assert.equal((await fetch(`${url}/api/admin/analytics?adminKey=railplus_admin_2026`)).status, 401);
      assert.equal((await fetch(`${url}/api/admin/analytics/clear?adminKey=railplus_admin_2026`, { method: 'POST' })).status, 401);
    });

    // 2. Empty / whitespace-only ADMIN_API_KEY: deny even matching empty/whitespace client keys
    for (const emptyEnv of ['', '   ']) {
      process.env.ADMIN_API_KEY = emptyEnv;
      await withServer({ analytics: isolatedAnalytics }, async url => {
        assert.equal((await fetch(`${url}/api/admin/analytics`, { headers: { 'x-admin-key': emptyEnv } })).status, 401);
        assert.equal((await fetch(`${url}/api/admin/analytics/clear`, { method: 'POST', headers: { 'x-admin-key': '   ' } })).status, 401);
        assert.equal((await fetch(`${url}/api/admin/analytics`, { headers: { 'x-admin-key': 'railplus_admin_2026' } })).status, 401);
      });
    }
    assert.equal(summaryCalls, 0);
    assert.equal(clearCalls, 0);

    // 3. Valid server-side dummy ADMIN_API_KEY: allow exact match, deny missing/empty/wrong/legacy key
    const dummyEnvKey = 'local-dummy-admin-secret-2026';
    process.env.ADMIN_API_KEY = dummyEnvKey;
    await withServer({ analytics: isolatedAnalytics }, async url => {
      // Denied cases for both endpoints
      assert.equal((await fetch(`${url}/api/admin/analytics/clear`, { method: 'POST' })).status, 401);
      assert.equal((await fetch(`${url}/api/admin/analytics/clear`, { method: 'POST', headers: { 'x-admin-key': '' } })).status, 401);
      assert.equal((await fetch(`${url}/api/admin/analytics/clear`, { method: 'POST', headers: { 'x-admin-key': 'wrong-key' } })).status, 401);
      assert.equal((await fetch(`${url}/api/admin/analytics/clear`, { method: 'POST', headers: { 'x-admin-key': 'railplus_admin_2026' } })).status, 401);
      assert.equal((await fetch(`${url}/api/admin/analytics/clear?adminKey=wrong-key`, { method: 'POST' })).status, 401);
      assert.equal((await fetch(`${url}/api/admin/analytics/clear?adminKey=${encodeURIComponent(dummyEnvKey)}`, {
        method: 'POST',
        headers: { 'x-admin-key': 'wrong-key' }
      })).status, 401);
      assert.equal(clearCalls, 0);

      // Authorized via header
      const getOk = await fetch(`${url}/api/admin/analytics`, { headers: { 'x-admin-key': dummyEnvKey } });
      assert.equal(getOk.status, 200);
      assert.equal(summaryCalls, 1);

      const clearHeaderOk = await fetch(`${url}/api/admin/analytics/clear`, {
        method: 'POST',
        headers: { 'x-admin-key': dummyEnvKey }
      });
      assert.equal(clearHeaderOk.status, 200);
      assert.equal((await clearHeaderOk.json()).success, true);
      assert.equal(clearCalls, 1);

      // Authorized via query param (used by website dashboard)
      const clearQueryOk = await fetch(`${url}/api/admin/analytics/clear?adminKey=${encodeURIComponent(dummyEnvKey)}`, {
        method: 'POST'
      });
      assert.equal(clearQueryOk.status, 200);
      assert.equal(clearCalls, 2);
    });
  } finally {
    if (prevEnvKey === undefined) delete process.env.ADMIN_API_KEY;
    else process.env.ADMIN_API_KEY = prevEnvKey;
  }
});
