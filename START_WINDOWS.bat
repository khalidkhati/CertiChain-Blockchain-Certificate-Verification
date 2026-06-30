@echo off
cd /d "%~dp0"
echo Installing required packages...
call npm install
if errorlevel 1 goto error
echo.
echo Starting CertiChain at http://localhost:3000
start "" http://localhost:3000
call npm start
goto end
:error
echo.
echo The project could not start. Make sure Node.js 22 or newer is installed.
pause
:end
