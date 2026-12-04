# splice-downloader

Splice 검색 결과에서 현재 페이지의 미리 듣기를 선택한 순번부터 개별 48 kHz / 24비트 PCM WAV로 저장하는 Chrome 확장 프로그램입니다.

## 설치와 사용

1. Chrome 116 이상에서 `chrome://extensions`를 열고 **개발자 모드**를 켭니다.
2. **압축해제된 확장 프로그램을 로드합니다**를 눌러 `SINE/splice-downloader` 폴더를 선택합니다. 이미 이 폴더에서 설치했다면 `splice-downloader` 카드의 새로고침 버튼을 누릅니다. 이전 경로에서 설치한 경우에는 새 폴더를 로드하고 저장 폴더를 다시 선택합니다.
3. [Splice 샘플 검색](https://splice.com/sounds/search/samples)을 열거나 새로고침하고 SINE의 **저장 폴더 설정**에서 이 확장 프로그램 폴더 옆의 `SINE/splice-samples`를 선택합니다. SINE은 마지막으로 선택한 폴더를 기억합니다. 가운데 **이전·다음** 버튼으로 시작 순번을 정한 뒤 **녹음**을 누릅니다. 탭을 새로고침하면 시작 순번은 1번으로 돌아갑니다.
4. Chrome 공유 창에서 현재 Splice 탭과 **탭 오디오 공유**를 선택합니다. 녹음은 목록 끝에서 종료되며, **중지**를 누르면 Splice 재생도 멈춥니다. Splice에서 재생을 중지하면 진행 중인 샘플은 폐기하고, 이미 완료된 파일은 유지합니다. 자동 전환 때는 재생 버튼을 다시 찾고, 재생할 수 없는 항목만 건너뜁니다.

**페이지 다운로드**는 탭 공유 없이 선택한 샘플의 재생을 시작합니다. Splice 플레이어가 미리 듣기 응답을 복원하고 디코딩한 재생용 오디오 버퍼가 준비되면 WAV와 JSON을 저장하고 다음 샘플로 넘어갑니다. 응답이 없거나, 부분 응답이거나, 재생용 버퍼를 확인할 수 없으면 해당 샘플을 건너뜁니다. 이미 플레이어에 캐시된 샘플은 탭을 새로고침해야 다시 감지할 수 있습니다. 이 모드에서 저장된 JSON의 `capture_method`는 `decoded-preview`입니다.

### 감지 모드 데이터 흐름

페이지 다운로드는 스피커에서 나는 소리를 다시 녹음하지 않습니다. Splice가 브라우저 내부에서 디코딩한 `AudioBuffer`를 받아 WAV로 변환합니다. 따라서 OS 볼륨, 시스템 음소거, 스피커 출력 여부와 무관하며 다른 프로그램의 소리도 포함하지 않습니다.

```mermaid
sequenceDiagram
    participant U as 사용자
    participant S as Splice 페이지
    participant F as fetch 후킹
    participant D as decodeAudioData
    participant W as SINE 변환기 (페이지)
    participant C as SINE 컨트롤 패널
    participant O as Offscreen 저장소
    participant P as 지정 폴더

    U->>C: 페이지 다운로드 클릭
    C->>S: 샘플 재생 버튼 클릭
    S->>F: 미리듣기 MP3 요청
    F->>F: Splice 미리듣기 URL 확인
    F-->>S: 원래 fetch 응답 반환
    S->>D: MP3 데이터 디코딩
    D-->>W: Float32 AudioBuffer 전달
    W->>W: 필요하면 Float32 상태에서 48 kHz로 리샘플링
    W->>W: 24비트 정수 PCM WAV로 인코딩
    W-->>C: WAV Blob 전달
    C->>O: WAV와 샘플 메타데이터 전달
    O->>O: 패키지·샘플 파일명 결정
    O->>P: 샘플 WAV 저장
    O->>P: 메타데이터 JSON 저장
    P-->>U: 저장 완료 상태 표시
```

감지 모드는 필요할 때 Float32 상태에서 48 kHz로 리샘플링한 뒤, 디코딩된 파형을 24비트 PCM으로 한 번만 양자화합니다. 녹음 모드는 탭 오디오를 디코딩해 같은 WAV 규격으로 저장합니다.

**다운로드 현황**은 현재 페이지의 전체 샘플 수와 저장된 샘플 수를 표시합니다. 작업 중에는 시작 번호와 파일명이 현재 샘플로 함께 이동합니다. 중지 후 다시 시작하면 중지 당시의 샘플부터 확인합니다.

패널의 `절약한 크레딧`은 선택한 저장 폴더 안의 JSON 메타데이터 파일 수를 기준으로 계산합니다. Splice는 샘플 하나를 1크레딧으로 안내하므로 JSON 1개를 1크레딧으로 셉니다. 예상 금액은 Splice Sounds 플랜의 월 $12.99·약 100크레딧을 기준으로 `$0.1299/크레딧`을 적용한 참고값이며, 실제 구독 플랜·프로모션·환율에 따라 달라질 수 있습니다. [Splice 요금 안내](https://splice.com/plans)

## 저장 파일

`SINE/splice-samples`를 선택하면 `splice-samples/<팩 이름>/<샘플 이름>.wav`와 같은 이름의 JSON을 저장합니다. WAV는 48 kHz / 24비트 PCM이며 패널에는 `WAV 4824`로 표시합니다. Git은 `splice-samples` 아래의 WAV를 제외합니다.

JSON에는 Splice에 표시된 원래 파일명, Key, BPM, 팩 이름과 링크, One-Shot/Loop, 길이, 태그, 악기, 장르, 검색 페이지와 녹음 시각이 포함됩니다. 화면에서 확인할 수 없는 단일 값은 `null`입니다. 악기와 장르는 Splice 분류와 일치하는 태그를 사용하며, 원래 태그는 그대로 보존합니다.

새로 저장하는 JSON에는 감지와 녹음 모두 실제 WAV 헤더에서 확인한 `audio_format` (`wav`), `sample_rate_hz` (`48000`), `bit_depth` (`24`), `duration_seconds` (실제 길이, 초 단위)가 들어갑니다. 기존 `duration`은 Splice 목록의 표시값으로 유지하며, 감지 모드의 `preview_duration_seconds`도 계속 기록합니다.

## 중복 확인

선택한 폴더에서 `<팩 이름>/<샘플 기본 이름>.json`이 있으면 다운로드 완료로 표시하고 건너뜁니다. 이전 버전의 날짜 폴더에 저장된 JSON도 인식합니다. 같은 이름의 샘플도 팩이 다르면 별도로 처리합니다. 샘플을 다시 저장하려면 해당 JSON을 이동하거나 삭제한 뒤 다시 시작합니다.

48 kHz / 24비트 형식은 새로 저장하는 WAV에 적용됩니다. 기존 16비트 WAV를 이 규격으로 다시 받으려면 미리 듣기를 다시 감지해 저장합니다.
