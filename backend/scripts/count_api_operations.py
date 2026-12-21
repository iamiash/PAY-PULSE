"""Print the documented HTTP operation and path counts for the FastAPI app."""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.main import app  # noqa: E402


def main() -> None:
    paths = app.openapi()["paths"]
    methods = {"get", "post", "put", "patch", "delete", "head", "options"}
    operations = sum(1 for path_item in paths.values() for method in path_item if method.lower() in methods)
    print(f"{operations} HTTP operations across {len(paths)} OpenAPI paths")


if __name__ == "__main__":
    main()
