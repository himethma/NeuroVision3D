#!/usr/bin/env python3
"""Delete even-numbered DICOM slices per modality.

Replicates delete_even_slices.bat behavior in a cross-platform way.
"""

from __future__ import annotations

import argparse
from pathlib import Path
import sys


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Delete even-numbered DICOM slices per modality after confirmation.",
    )
    parser.add_argument(
        "--base-dir",
        required=True,
        help="Base directory containing modality subfolders.",
    )
    parser.add_argument(
        "--patient-code",
        default="00000",
        help="Patient code used in file name pattern.",
    )
    parser.add_argument(
        "--modalities",
        nargs="+",
        default=["flair", "t1", "t1ce", "t2"],
        help="List of modality folder names.",
    )
    parser.add_argument(
        "--yes",
        action="store_true",
        help="Delete without confirmation.",
    )
    return parser.parse_args()


def build_delete_list(base_dir: Path, patient_code: str, modalities: list[str]) -> list[Path]:
    delete_list: list[Path] = []

    print("=========================================")
    print("Files that WILL be deleted (all modalities)")
    print("=========================================")
    print()

    for modality in modalities:
        print(f"--- Modality: {modality} ---")
        count = 0
        pattern = f"BraTS2021_{patient_code}_{modality}_*.dcm"
        modality_dir = base_dir / modality

        paths = sorted(modality_dir.glob(pattern))
        for path in paths:
            count += 1
            if count % 2 == 0:
                print(f"{modality}/{path.name}")
                delete_list.append(path)
        print()

    print("=========================================")
    print()
    return delete_list


def confirm_delete() -> bool:
    response = input("Proceed with deleting ALL listed files? (Y/N): ").strip()
    return response.lower() == "y"


def main() -> int:
    args = parse_args()
    base_dir = Path(args.base_dir)

    delete_list = build_delete_list(base_dir, args.patient_code, args.modalities)

    if not delete_list:
        print("No files matched the pattern. Nothing to delete.")
        return 0

    if not args.yes and not confirm_delete():
        print("Aborted. No files were deleted.")
        return 0

    print()
    print("Deleting files...")
    print("=========================================")

    for path in delete_list:
        try:
            path.unlink()
            print(f"Deleted {path.name}")
        except FileNotFoundError:
            print(f"Skipped (not found): {path.name}")
        except PermissionError:
            print(f"Skipped (permission denied): {path.name}")

    print("=========================================")
    print("Done.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
