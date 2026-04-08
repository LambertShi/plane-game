@echo off
title Plane Game - Online Mode
color 0A
cd /d "%~dp0"

echo ============================================
echo   Multiplayer Plane Game - Going Online!
echo ============================================
echo.

echo [Step 1/2] Starting game server...
start "GameServer" /MIN cmd /k "cd /d %~dp0 && node server\index.mjs"
timeout /t 4 /nobreak > nul

echo [Step 2/2] Creating public tunnel...
echo (This may take a few seconds...)
echo.
node tunnel.cjs

echo.
echo ============================================
echo   Check tunnel_url.txt for your public URL
echo ============================================
echo.
echo Keep this window open to stay online!
echo Press Ctrl+C to stop.
pause
