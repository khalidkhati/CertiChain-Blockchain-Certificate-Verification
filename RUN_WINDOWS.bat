@echo off
cd /d "%~dp0application"
call npm install
call npm start
pause
