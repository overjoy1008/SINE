# SINE 로고 애니메이션

**Suno Is Not Enough → SINE** · 4.5초 · 16:9

프로젝트 README의 [검정 배경 GIF](exports/white-on-black-readme.gif)는 기존 [흰 로고·검정 배경 영상](exports/white-on-black-60fps.mp4)을 960 × 540, 15 fps로 변환한 것입니다. 로고 디자인과 애니메이션은 원본을 그대로 사용합니다.

첫 화면에서는 글자가 0.08초 간격으로 20px 아래에서 올라옵니다. 소문자가 사라지면 S·I·N·E가 같은 크기를 유지하면서 중앙으로 모입니다. S와 I의 높이 비율은 약 2.35:1입니다.

## 웹에서 사용하기

이 폴더의 `sine-logo.mjs`, `motion.mjs`, `glyphs.mjs`, `letters.png`를 같은 디렉터리에 배포합니다. 페이지에 모듈을 한 번 불러온 뒤 원하는 조합의 요소를 추가하세요.

```html
<script type="module" src="./logo-animation/sine-logo.mjs"></script>
<sine-logo ink="black" background="solid"></sine-logo>
<sine-logo ink="white" background="solid"></sine-logo>
<sine-logo ink="black" background="transparent"></sine-logo>
<sine-logo ink="white" background="transparent"></sine-logo>
```

부모 요소의 너비에 맞춰 자동 재생한 뒤 마지막 프레임을 유지합니다. 다시 재생하려면 요소의 `play()`를 호출하세요. 사용자가 동작 줄이기를 설정한 경우 완성된 짧은 로고가 표시됩니다.

로컬에서 네 조합을 비교하려면 이 폴더에서 `python3 -m http.server 8000`을 실행한 다음 브라우저에서 `http://localhost:8000/`을 엽니다. 데모의 회색 바탕은 투명도를 확인하기 위한 페이지 배경입니다.

## 60fps 영상

1920 × 1080, 4.5초, 270프레임입니다. 웹 컴포넌트와 같은 모션을 초당 60회 샘플링했습니다.

| 로고 | 단색 배경 · H.264 MP4 | 투명 배경 · ProRes 4444 MOV |
|---|---|---|
| 검정 | [흰 배경](exports/black-on-white-60fps.mp4) | [투명 배경](exports/black-transparent-60fps.mov) |
| 흰색 | [검정 배경](exports/white-on-black-60fps.mp4) | [투명 배경](exports/white-transparent-60fps.mov) |
