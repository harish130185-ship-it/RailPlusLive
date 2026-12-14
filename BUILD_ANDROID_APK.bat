@echo off
title RailPlus - Android APK ^& AAB Build Script
color 0b
echo =================================================================
echo       RailPlus - Android Release Build (APK ^& AAB Bundle)
echo =================================================================
echo.

set JAVA_HOME=C:\Users\Haris\.jdk17\jdk-17.0.21.1+2
if not exist "%JAVA_HOME%\bin\java.exe" (
    set JAVA_HOME=C:\Program Files\Android\Android Studio\jbr
)
set PATH=%JAVA_HOME%\bin;%PATH%

echo [*] Using Java JDK: %JAVA_HOME%
echo [*] Building signed Release APK and AAB Bundle...
echo.

cd /d "%~dp0android"
call gradlew.bat assembleRelease bundleRelease

if %ERRORLEVEL% NEQ 0 (
    echo.
    echo [X] Build Failed! Check the errors above.
    echo.
    pause
    exit /b %ERRORLEVEL%
)

echo.
echo [*] Release files exported automatically by Gradle (exportArtifacts task):
echo.
echo   1. railplus.apk            - Signed Release APK (root + website/)
echo   2. railplus.aab            - Signed Release Bundle (Google Play Console)
echo   3. railplus-v*.apk / .aab  - Versioned copies in project root
echo =================================================================
echo.
pause
