@echo off
rem Builds the DraftGap installer and puts it in the dist folder.
cd /d "%~dp0"

where bun >nul 2>nul
if errorlevel 1 goto nobun
where cargo >nul 2>nul
if errorlevel 1 goto nocargo

call bun install --frozen-lockfile
if errorlevel 1 goto failed
call bun run dist
if errorlevel 1 goto failed

start "" "%~dp0dist"
pause
exit /b 0

:nobun
echo Bun is missing. Install it with this command, then open a new window:
echo   winget install Oven-sh.Bun
pause
exit /b 1

:nocargo
echo Rust is missing. Install it with this command, then open a new window:
echo   winget install Rustlang.Rustup
echo It also needs "Desktop development with C++" from Visual Studio Build Tools.
pause
exit /b 1

:failed
echo.
echo The build failed. The reason is shown above.
pause
exit /b 1
