@echo off
cd /d "%~dp0"
where node >nul 2>nul || (echo Sovereign needs Node.js 18 or later. Install it from https://nodejs.org, then open this file again. & pause & exit /b 1)
node app\bin\sovereign.js setup --open
pause
