# SINE

<p align="center">
  <a href="https://sine-demo-page.overjoy1008.chatgpt.site/">
    <img src="logo-animation/exports/white-on-black-readme.gif" alt="Suno Is Not Enough → SINE" width="720">
  </a>
</p>

<p align="center"><strong>Suno Is Not Enough</strong></p>

<p align="center">
  <a href="https://sine-demo-page.overjoy1008.chatgpt.site/">
    <img src="https://img.shields.io/badge/SINE_DEMO-PLAY_%E2%96%B6-B8F2D5?style=for-the-badge&amp;labelColor=111111" alt="SINE Demo Page 열기" height="36">
  </a>
</p>

SINE은 허밍이나 레퍼런스 음원으로 기존 샘플을 찾는 음악 제작 도구입니다. 머릿속 멜로디를 검색어로 옮기기 어렵거나, 레퍼런스에서 들리는 특정 악기의 소리를 찾고 싶을 때 쓸 수 있는 검색 경험을 기획합니다. Serum 2를 활용한 신스 사운드 재현과 Suno 연동 작곡 튜토리얼도 후속 아이디어로 검토합니다.

[Notion 원안](https://app.notion.com/p/SINE-Suno-Splice-Is-Not-Enough-42a0c92994a080d1a652ce870306dee8) · [제품 기획서](PRODUCT_PLAN.md)

## 공개 데모

[**SINE Demo Page ↗**](https://sine-demo-page.overjoy1008.chatgpt.site/)

Heads Up과 See Parts of You의 원곡·드럼 스템을 듣고, 악기별 샘플 후보를 비교할 수 있습니다. 미리 계산한 검색 결과를 제공하는 정적 데모입니다. [데모 구성과 로컬 실행 방법](web-demo/README.md)

## 현재 제공하는 기능

Chrome 확장 프로그램 `splice-downloader`는 Splice 미리듣기를 개별 **48 kHz / 24비트 PCM WAV**와 샘플 메타데이터 JSON으로 저장합니다.

1. Chrome의 `chrome://extensions`에서 **개발자 모드**를 켜고, **압축해제된 확장 프로그램을 로드합니다**에서 `splice-downloader` 폴더를 선택합니다.
2. Splice에서 SINE 패널을 열고 저장 폴더로 `SINE/splice-samples`를 선택합니다.
3. 시작할 샘플을 고르고 **페이지 다운로드** 또는 **녹음**을 누릅니다.

저장 위치는 `splice-samples/<팩 이름>/`입니다. JSON에는 파일 포맷, 샘플레이트, 비트 깊이, 실제 길이(초)가 들어갑니다. Git은 이 경로의 WAV를 제외합니다. [확장 프로그램 설치 및 사용 안내](splice-downloader/README.md)

## 후속 기획 · 음원에서 악기별 Splice 샘플 찾기

1. 레퍼런스 음원을 들려주거나 파일로 올립니다. 필요하면 특정 악기가 잘 들리는 구간을 지정합니다.
2. 킥, 베이스, 피아노, 신스 등 찾고 싶은 악기를 고릅니다. 선택한 악기가 두드러지는 구간을 분석하고, 필요한 경우 다른 소리와 분리해 비교할 특징을 추출합니다.
3. Splice 카탈로그에서 후보를 찾아 샘플명, 팩, 비교 근거와 **공식 Splice 링크**를 보여줍니다. 개별 샘플 링크를 확인할 수 있으면 우선 제공하고, 팩 링크만 확인되면 그 점을 표시합니다.

결과에는 음색이나 타격감이 비슷한 **유사 샘플**과, 시간 정렬 후 오디오 특징이 강하게 일치하는 **사용 샘플 추정**을 구분해 표시합니다. 믹싱이나 이펙트로 판단이 어려우면 유사 후보로 표시하거나 후보가 부족하다고 안내합니다. 사용자는 Splice에서 후보를 직접 비교할 수 있습니다.

## 로컬 오디오 검색 PoC

Splice 샘플로 만든 스테레오 믹스에서 킥·스네어·하이햇을 검색합니다. [곡, 순위표, A/B 청취 자료와 실행 방법](poc/README.md)
