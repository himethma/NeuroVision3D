# delete_even_slices.py

Deletes every even-numbered DICOM slice per modality after listing what will be removed and asking for confirmation.

## Run

From the repository root:

- macOS/Linux:
  - `python3 scripts/delete_even_slices.py`
- Windows:
  - `python scripts\delete_even_slices.py`

Required flag:

- `--base-dir <path>`

Optional flags:

- `--patient-code <code>` (default: `00000`)
- `--modalities <list>` (default: `flair t1 t1ce t2`, space-separated)
- `--yes` (default: off, skip confirmation)
