import uvicorn

from .api.settings import get_settings


def main() -> None:
    s = get_settings()
    uvicorn.run("goldenhour.api.app:app", host=s.api_host, port=s.api_port)


if __name__ == "__main__":
    main()
