@echo off
setlocal EnableDelayedExpansion

REM === CONFIG ===
set BASE_DIR=D:\brain_tumor_images\dicom_output_reduced
set PATIENT_CODE=00000
set MODALITIES=flair t1 t1ce t2

echo =========================================
echo Files that WILL be deleted (all modalities)
echo =========================================
echo.

set DELETE_LIST=

REM === FIRST PASS: list files to delete ===
for %%M in (%MODALITIES%) do (
    echo --- Modality: %%M ---
    set COUNT=0

    for %%F in ("%BASE_DIR%\%%M\BraTS2021_!PATIENT_CODE!_%%M_*.dcm") do (
        set /a COUNT+=1
        set /a MOD=!COUNT! %% 2

        if !MOD! EQU 0 (
            echo %%M\%%~nxF
            set DELETE_LIST=!DELETE_LIST! "%%F"
        )
    )
    echo.
)

echo =========================================
echo.

REM === CONFIRMATION ===
set /p CONFIRM=Proceed with deleting ALL listed files? (Y/N): 

if /I NOT "%CONFIRM%"=="Y" (
    echo Aborted. No files were deleted.
    pause
    exit /b
)

echo.
echo Deleting files...
echo =========================================

REM === SECOND PASS: delete ===
for %%F in (%DELETE_LIST%) do (
    del %%F
    echo Deleted %%~nxF
)

echo =========================================
echo Done.
pause