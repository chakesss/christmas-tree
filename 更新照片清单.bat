@echo off
rem Rewrite photos.js from the images in the photos folder.
rem Keep this file ASCII-only: cmd.exe mis-parses UTF-8 lines that contain Chinese,
rem so every Chinese message is printed by the scripts in tools\ instead.
rem System tools are called by their full path so that same-named Git/Unix tools on PATH
rem (find.exe, where.exe) can never get in the way.
chcp 65001 >nul
setlocal
cd /d "%~dp0"
title Update photo list
set "SYS=%SystemRoot%\System32"

rem 1) Node.js
"%SYS%\where.exe" node >nul 2>nul
if not errorlevel 1 (
  node tools\update_photos.js
  goto done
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
  goto done
)

rem 3) Neither is installed.
powershell -NoProfile -EncodedCommand JABQAHIAbwBnAHIAZQBzAHMAUAByAGUAZgBlAHIAZQBuAGMAZQA9ACcAUwBpAGwAZQBuAHQAbAB5AEMAbwBuAHQAaQBuAHUAZQAnADsAWwBDAG8AbgBzAG8AbABlAF0AOgA6AE8AdQB0AHAAdQB0AEUAbgBjAG8AZABpAG4AZwA9AFsAVABlAHgAdAAuAEUAbgBjAG8AZABpAG4AZwBdADoAOgBVAFQARgA4ADsAWwBDAG8AbgBzAG8AbABlAF0AOgA6AFcAcgBpAHQAZQBMAGkAbgBlACgAIgChbAlnfmIwUiAATgBvAGQAZQAuAGoAcwAgABZiIABQAHkAdABoAG8AbgAM/+Bl1WzqgahS9GawZWdxR3IFblVTAjBgAG4A44mzUZ5S1WwI//tOCZAATipOCf8a/2AAbgAgACAAMQAuACAAiVvFiCAATgBvAGQAZQAuAGoAcwAI/24AbwBkAGUAagBzAC4AbwByAGcACf8OVAz/zZGwZcxT+1EsZ4dl9k4b/2AAbgAgACAAMgAuACAASFHQj0yIDDBTYgBfI1feixFoLgBiAGEAdAANMAz/KFdRf3WY5l0KTtKJuXAMMPRmYmNncUdyDTAJkOliZ3FHcgIwIgApAA==

:done
echo.
pause
