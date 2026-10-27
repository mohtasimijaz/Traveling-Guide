@echo off
rem Starts the admin website at http://localhost:5174
cd /d "%~dp0"
npx vite --port 5174
