@echo off
cd /d "%~dp0"
del /q data\certichain.db data\certichain.db-shm data\certichain.db-wal 2>nul
echo Database reset. Run START_WINDOWS.bat to create fresh demo data.
pause
