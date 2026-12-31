@echo off
setlocal
set "APP=%~dp0scripts\picker.py"
if not exist "%APP%" set "APP=%~dp0hjy-agent\scripts\picker.py"
if not exist "%APP%" goto missing
where.exe pythonw.exe >nul 2>nul
if errorlevel 1 goto missing
start "" pythonw.exe -B "%APP%"
exit /b
:missing
echo Please check Python with Tk and the hjy-agent folder.
pause
