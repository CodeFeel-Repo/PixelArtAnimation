@echo off
setlocal DisableDelayedExpansion

echo ========================================
echo GitHub repository initialization
echo ========================================

if "%~1"=="" goto :usage
if "%~2"=="" goto :usage
if "%~3"=="" goto :usage

set "GIT_USER_NAME=%~1"
set "GIT_USER_EMAIL=%~2"
set "REPOSITORY_URL=%~3"

where git >nul 2>&1 || goto :missing_git

echo.
echo Initializing the repository...

git init . || goto :git_error
git config --global user.name "%GIT_USER_NAME%" || goto :git_error
git config --global user.email "%GIT_USER_EMAIL%" || goto :git_error
git add . || goto :git_error
git rev-parse --verify HEAD >nul 2>&1
if errorlevel 1 goto :first_commit

git diff --cached --quiet
if errorlevel 1 goto :update_commit
goto :configure_remote

:first_commit
git commit -m "First Commit" || goto :git_error
goto :configure_remote

:update_commit
git commit -m "Update" || goto :git_error

:configure_remote
git remote get-url origin >nul 2>&1
if errorlevel 1 goto :add_origin

git remote set-url origin "%REPOSITORY_URL%" || goto :git_error
goto :show_remote

:add_origin
git remote add origin "%REPOSITORY_URL%" || goto :git_error

:show_remote
git remote -v || goto :git_error
git branch -M main || goto :git_error
git push -u origin main || goto :git_error

echo.
echo GitHub initialization completed successfully.
exit /b 0

:missing_git
echo.
echo [ERROR] Git is not installed or is not available in PATH.
exit /b 1

:git_error
echo.
echo [ERROR] A Git command failed. Fix the message above and run this file again.
exit /b 1

:usage
echo.
echo Usage: %~nx0 "user.name" "user.email" "repository-url"
echo Example: %~nx0 "CodeFeel-Repo" "user@example.com" "https://github.com/user/repository.git"
exit /b 1
