# macOS 배포 앱의 코드 서명 유지

- 설치된 `Vyact.app` 번들(`process.resourcesPath` 및 그 하위 경로)은 실행 중 읽기 전용으로 취급한다. Python 바이트코드(`.pyc`, `__pycache__`), 캐시, 로그, 임시 파일, 다운로드 파일은 기존 앱 데이터 디렉터리나 OS 임시 디렉터리에 저장한다.
- Electron에서 Python을 실행하는 경로를 추가하거나 수정할 때는 기존 `getChildProcessEnv()`를 재사용한다. 별도 환경 변수를 넘기더라도 패키징된 macOS 앱의 `PYTHONDONTWRITEBYTECODE=1`이 유지되도록 한다. Python을 `-I` 또는 `-E`로 실행하면 이 환경 변수가 무시되므로 `-B`를 명시한다.
- macOS 패키징 또는 런타임 실행 경로를 변경하면, 서명된 테스트 앱을 실제로 실행한 뒤 해당 앱 경로로 `codesign --verify --deep --strict "/Applications/Vyact.app"`을 실행해 코드 서명이 유지되는지 확인한다. 화면 공유를 변경할 때는 ‘Vyact 창만 공유’와 ‘모니터 전체 공유’의 실제 미리보기를 각각 확인한다.
