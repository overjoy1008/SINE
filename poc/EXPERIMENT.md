# Heads Up 드럼 분리와 샘플 검색 실험

로컬 Splice 원샷을 후보로 두고, 스테레오 믹스에서 실제 사용한 드럼을 얼마나 되찾을 수 있는지 검증했다. 이어 정답표가 없는 `Heads Up - reference 4 bars.wav`에서 원곡 믹스와 Hybrid Demucs 드럼 스템의 검색 결과를 비교했다.

## 구성

- Ubuntu에서 로컬 Splice WAV 21,524개를 조사했다. 정규화 PCM으로 중복을 묶은 드럼 후보는 킥 1,633개, 스네어 1,482개, 클랩 739개, 하이햇 960개였다.
- 시드 41과 907로 각각 115 BPM, 4/4, 8마디 검증용 믹스를 만들었다. Tape & Vinyl Drums 원샷과 Future Soul 키·베이스 루프를 사용했다. 두 곡에서 세 드럼 원샷이 모두 바뀌었다.
- Bubblewrap으로 격리한 검색 프로세스는 믹스와 후보 색인을 읽는다. 대역별 타격 검출, 타격 여러 개의 로그 멜과 감쇠 거리, 반복 파형 상관을 사용해 순위를 계산한다. 정답표를 다른 경로로 옮겼을 때 예측 파일이 바이트 단위로 일치했다.
- 브라우저 리뷰에서 후보 클릭과 ↑·↓ 탐색, 실제 원샷과 검색 1위 청취, 실제·검색 타격 표시를 제공한다. 정밀 비교는 타격을 정렬하고 10.7·21.3·42.7 ms STFT 창과 5 ms 간격의 주파수 대역별 dB 차이를 표시한다. 오른쪽 순위는 기존 검색 점수를 따른다.

## 정답을 아는 실험

| 실험 | 킥 실제 순위 | 스네어 실제 순위 | 하이햇 실제 순위 | ±30 ms 타격 일치 |
|---|---:|---:|---:|---|
| 기준곡 41 | 1/1,633 | 1/1,482 | 1/960 | 30/30 · 17/17 · 65/65 |
| 검증곡 907 | 1/1,633 | 1/1,482 | 1/960 | 31/31 · 17/17 · 63/65 |
| 검증곡 907 · 드럼 분리 | 1/1,633 | 1/1,482 | 1/960 | 31/31 · 17/17 · 63/65 |

검증곡 원곡과 분리 스템을 같은 실제 드럼 합과 비교한 SI-SDR은 **4.34 dB → 15.28 dB**였다. 두 곡에서 검색 1위의 파일 SHA-256은 실제 WAV와 일치했다. 기준곡의 원본 묶음을 후보에서 제외하면 스네어는 실제 17회에 40회 검출됐고, 하이햇은 실제 65회 중 43회가 ±30 ms 이내에서 일치했다.

## Heads Up · 정답표 없는 실험

48 kHz 스테레오 6.32초를 사용했다. TorchAudio의 Hybrid Demucs `HDEMUCS_HIGH_MUSDB_PLUS`를 CPU에서 실행해 44.1 kHz 드럼 스템을 만들었다. 두 입력에 같은 검색 코드와 색인을 사용했다.

| 파트 | 원곡 믹스 1위 | 드럼 스템 1위 | 스템 1위의 원곡 검색 순위 → 스템 검색 순위 | 전대역 파형 상관 절댓값 중앙값 |
|---|---|---|---:|---:|
| 킥 | `KSHMR_Stadium_Kick_08_-_Clean.wav` | `OLIVER_kick_boom_bap.wav` | 2 → 1 | 0.807 → 0.829 |
| 스네어 | `KSHMR_sok5_snare_hard_shatter_C#.wav` | `DECAP_DTKX_snare_spacey_wide.wav` | 606 → 1 | 0.151 → 0.163 |
| 클랩 | `KSHMR_Clap_Heavy_06.wav` | `hn_clap_ess.wav` | 259 → 1 | 0.172 → 0.184 |
| 하이햇 | `TVD_hat_tape_vinyl_open_real.wav` | `BOI1DA_hihat_11.wav` | 792 → 1 | 0.266 → 0.681 |

상관 비교는 파트별 스템 1위 후보를 두 입력의 같은 여섯 기준 시각에 대조했다. 각 입력에서는 기준 시각 ±25 ms 안에서 파형을 정렬했다. 하이햇과 킥에서 후보를 좁힐 근거를 얻었고 스네어와 클랩은 상관이 낮았다. Heads Up에 실제로 어떤 샘플이 쓰였는지는 미확인이다.

## 재현과 후보 모델

[재현 명령과 로컬 리뷰 안내](README.md). 실험 브랜치에는 코드와 결과 요약을 기록한다. 원본 오디오, 생성 WAV, 후보 색인, 정답표, 가상환경, 모델 캐시는 이 PC에서 관리한다.

Hybrid Demucs는 이 PC에서 실행한 기준 모델이다. 비교 후보로는 4스템 분리용 SCNet XL IHF, 많은 악기를 한 번에 보는 MVSep Mega 53, 타격 전사용 ADT_STR, 드럼 개별 스템 분리용 Separate-and-Detect가 있다. 모델별 SINE 비교 실험은 아직 수행하지 않았다. [SCNet 체크포인트](https://github.com/ZFTurbo/Music-Source-Separation-Training/blob/main/docs/pretrained_models.md) · [Mega 53 릴리스](https://github.com/ZFTurbo/Music-Source-Separation-Training/releases/tag/v1.0.21) · [ADT_STR](https://github.com/pier-maker92/ADT_STR) · [Separate-and-Detect](https://huggingface.co/ddman1101/Separate-and-Detect)
