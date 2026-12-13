@echo off
rem Particle Christmas Tree launcher.
rem Keep this file ASCII-only: cmd.exe mis-parses UTF-8 lines that contain Chinese,
rem so every Chinese message is printed by the scripts in tools\ instead.
rem System tools are called by their full path so that same-named Git/Unix tools on PATH
rem (find.exe, ping.exe, where.exe) can never get in the way.
chcp 65001 >nul
setlocal
cd /d "%~dp0"
title Particle Christmas Tree
set "SYS=%SystemRoot%\System32"
set "PORT=8791"
set "URL=http://127.0.0.1:%PORT%/index.html"

rem 1) Node.js found: refresh the photo list from the photos folder, then start the local server.
"%SYS%\where.exe" node >nul 2>nul
if not errorlevel 1 (
  node tools\update_photos.js
  start "Christmas Tree server - close this window to stop" /min cmd /c "chcp 65001 >nul & node tools\serve.js %PORT%"
  goto open
)

rem 2) No Node.js: try Python. Skip the Microsoft Store placeholder, it only opens the store.
set "PLIST=%TEMP%\particle-tree-python.txt"
"%SYS%\where.exe" python > "%PLIST%" 2>nul
set "PY="
for /f "usebackq delims=" %%p in ("%PLIST%") do (
  echo %%p|"%SYS%\find.exe" /i "WindowsApps" >nul || set "PY=%%p"
)
del /q "%PLIST%" >nul 2>nul
if defined PY (
  "%PY%" tools\update_photos.py
  start "Christmas Tree server - close this window to stop" /min cmd /c "chcp 65001 >nul & "%PY%" tools\serve.py %PORT%"
  goto open
)

rem 3) Neither is installed: open the page straight from the disk. The list will not refresh by itself.
powershell -NoProfile -EncodedCommand JABQAHIAbwBnAHIAZQBzAHMAUAByAGUAZgBlAHIAZQBuAGMAZQA9ACcAUwBpAGwAZQBuAHQAbAB5AEMAbwBuAHQAaQBuAHUAZQAnADsAWwBDAG8AbgBzAG8AbABlAF0AOgA6AE8AdQB0AHAAdQB0AEUAbgBjAG8AZABpAG4AZwA9AFsAVABlAHgAdAAuAEUAbgBjAG8AZABpAG4AZwBdADoAOgBVAFQARgA4ADsAWwBDAG8AbgBzAG8AbABlAF0AOgA6AFcAcgBpAHQAZQBMAGkAbgBlACgAIgChbAlnfmIwUiAATgBvAGQAZQAuAGoAcwAgABZiIABQAHkAdABoAG8AbgAM//R2pWModU9tyIloVlNiAF9Rf3WYAjBgAG4A2Y/NeVNiAF+5ZQ9fC04M/2dxR3IFblVTDU4aT+qBqFL0ZrBlGv9gAG4AYmNncUdy9mX3iyhXUX91mOZdCk7SiblwDDD0ZmJjZ3FHcg0wDP8WYgWAimJncUdy9HalY9Zi249Rf3WYAjAiACkA
echo.
pause
start "" "index.html"
exit /b

:open
rem Give the server a moment, then open the page in the default browser.
"%SYS%\ping.exe" -n 3 127.0.0.1 >nul 2>nul
start "" "%URL%"
exit /b
