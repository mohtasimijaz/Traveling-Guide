@echo off
rem Runs the app in a web browser (for quick testing). Phones use "npx expo start" and the Expo Go app.
cd /d "%~dp0"
npx expo start --web --port 8081
