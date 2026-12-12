@echo off
setlocal
cd /d "%~dp0"
set "JAR=target\night-roost.jar"
if exist "night-roost.jar" set "JAR=night-roost.jar"
if not exist "%JAR%" (
  echo Building with Maven and JDK 21...
  call mvn -B -ntp package
  if errorlevel 1 goto failed
)
set "HOST=127.0.0.1"
set "PORT=3108"
set "PUBLIC_ORIGIN=http://127.0.0.1:3108"
set "SITE_ACCESS=private"
set "TRUST_PROXY=0"
set "DATABASE_PATH=data/java-local.sqlite"
set "MYSQL_URL="
set "CATALOG_PATH="
if exist "data\catalog.json" set "CATALOG_PATH=data/catalog.json"
if not defined CATALOG_PATH if exist "..\night-roost-selfhost-v16\lib\catalog.json" set "CATALOG_PATH=..\night-roost-selfhost-v16\lib\catalog.json"
set "ADMIN_PASSWORD="
for /f %%P in ('powershell.exe -NoProfile -Command "[Guid]::NewGuid().ToString('N')"') do set "ADMIN_PASSWORD=%%P"
if not defined ADMIN_PASSWORD goto failed
echo Night Roost - local preview only, Java 21
echo http://127.0.0.1:3108/admin
echo Temporary admin password: %ADMIN_PASSWORD%
echo Press Ctrl+C to stop.
java -jar "%JAR%"
if errorlevel 1 goto failed
exit /b 0
:failed
echo Cannot start Night Roost. Check Java 21, port 3108 and the messages above.
pause
exit /b 1
