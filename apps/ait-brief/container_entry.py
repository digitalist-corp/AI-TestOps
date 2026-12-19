"""Compose internal service. The shared credential is generated once on a private volume."""
import os
from pathlib import Path
from secrets import token_urlsafe

def prepare():
    path = Path("/auth/adapter")
    if not path.exists():
        with path.open("x") as f:
            f.write(token_urlsafe(40))
        path.chmod(0o400)
    os.environ["AIT_TOKEN"] = path.read_text().strip()

if __name__ == "__main__":
    prepare()
    from server import main
    main()
