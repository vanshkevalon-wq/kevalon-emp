@echo off
echo Starting Employee Attendance Management System...
echo.
echo Starting Backend Server on port 5000...
start "Backend Server" cmd /k "cd /d "%~dp0server" && node server.js"
timeout /t 2 /nobreak > nul
echo Starting Frontend on port 3000...
start "Frontend Dev Server" cmd /k "cd /d "%~dp0client" && npm run dev"
echo.
echo ============================================
echo  App running at: http://localhost:3000
echo  API running at: http://localhost:5000
echo ============================================
echo.
echo Login Credentials:
echo   Admin:      ADMIN001 / admin123
echo   Employee 1: EMP001   / emp123
echo   Employee 2: EMP002   / emp123
echo   Employee 3: EMP003   / emp123
echo.
pause
