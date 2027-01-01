@echo off
cd /d "%~dp0"
if exist serve.mjs cd ..
where node >nul 2>nul || (echo Install Node.js 22 or later first. & pause & exit /b 1)
node scripts/serve.mjs --lan
if errorlevel 1 pause
