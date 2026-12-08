# SINE 오디오 검색 PoC

기준곡과 검증곡은 각각 115 BPM, 4/4, 8마디, 약 17.14초입니다. Future Soul의 키와 펑크 베이스 루프에 Tape & Vinyl Drums의 원샷을 얹었습니다. 두 시드에서 킥·스네어·하이햇 선곡이 모두 바뀌고 킥·하이햇 패턴도 바뀝니다. 믹스는 48 kHz, 16비트 PCM 스테레오 WAV입니다.

Ubuntu 24.04.5 LTS에서 확인한 샘플 경로는 `/media/w-323/UbuntuData/Github/SINE/splice-samples`입니다. 이 저장소의 Splice 확장이 저장한 WAV 21,524개에서 PCM 데이터를 읽었습니다. 고유 드럼 후보는 킥 1,633개, 스네어 1,482개, 클랩 739개, 하이햇 960개입니다. 분류한 음악적 배경은 루프 2,229개, 원샷 1,726개입니다. 이 수는 로컬 WAV와 JSON을 기준으로 집계했습니다.

[실험 결과 요약](EXPERIMENT.md). 아래 WAV·HTML·결과 링크는 재현 명령을 실행한 로컬 체크아웃에서 열립니다.

## 듣기와 결과

| 실험 | 곡 | Top 3와 타격 평가 | 정답표 | 검색 JSON | A/B |
|---|---|---|---|---|---|
| 기준곡 · 시드 41 | [WAV](../outputs/sine-poc/demo/mix.wav) | [순위표](../outputs/sine-poc/demo/evaluation.md) | [JSON](../outputs/sine-poc/private/demo/ground_truth.json) | [JSON](../outputs/sine-poc/demo/predictions.json) | [Kick](../outputs/sine-poc/demo/ab/kick-ab.wav) · [Snare](../outputs/sine-poc/demo/ab/snare-ab.wav) · [Hi-hat](../outputs/sine-poc/demo/ab/hi-hat-ab.wav) |
| 검증곡 · 시드 907 | [WAV](../outputs/sine-poc/holdout/mix.wav) | [순위표](../outputs/sine-poc/holdout/evaluation.md) | [JSON](../outputs/sine-poc/private/holdout/ground_truth.json) | [JSON](../outputs/sine-poc/holdout/predictions.json) | [Kick](../outputs/sine-poc/holdout/ab/kick-ab.wav) · [Snare](../outputs/sine-poc/holdout/ab/snare-ab.wav) · [Hi-hat](../outputs/sine-poc/holdout/ab/hi-hat-ab.wav) |
| 기준곡 원본 제외 | [WAV](../outputs/sine-poc/demo/mix.wav) | [대체 후보표](../outputs/sine-poc/demo/evaluation-excluded.md) | [JSON](../outputs/sine-poc/private/demo/ground_truth.json) | [JSON](../outputs/sine-poc/demo/predictions-excluded.json) | [Kick](../outputs/sine-poc/demo/ab-excluded/kick-ab.wav) · [Snare](../outputs/sine-poc/demo/ab-excluded/snare-ab.wav) · [Hi-hat](../outputs/sine-poc/demo/ab-excluded/hi-hat-ab.wav) |

A/B 파일은 **원곡 첫 4.5초 → 0.5초 무음 → 1위 후보로 연주한 4.5초** 순서입니다. B는 해당 파트만 재생하며 예측 파일의 타격 시각과 강도를 사용합니다. 각 A/B 폴더에는 A와 파트별 B 파일도 있습니다.

## 실행

저장소 루트에서 실행합니다. 이 PC의 시스템 Python 3.12, NumPy 1.26.4, SciPy 1.11.4와 Bubblewrap을 사용했습니다. Ubuntu에서 의존성을 설치해야 한다면 `sudo apt install python3-numpy python3-scipy bubblewrap`을 사용합니다. 원샷 입력은 PCM WAV를 지원하며, 같은 이름의 JSON은 악기·루프 분류와 반주를 고를 때 사용합니다.

```bash
samples="$PWD/splice-samples"    # 다른 라이브러리는 이 경로만 변경
run="$PWD/outputs/sine-poc"
export OPENBLAS_NUM_THREADS=1

python3 poc/catalog.py build --samples "$samples" --out "$run/library"

# 1. make-demo
python3 poc/make_demo.py --inventory "$run/library/inventory.json" \
  --seed 41 --mix-dir "$run/demo" --truth "$run/private/demo/ground_truth.json"

# 2. search (별도 프로세스, /input에는 두 파일만 마운트)
poc/search-blind "$run/demo/mix.wav" "$run/library/catalog.npz" "$run/demo/predictions.json"

# 정답표를 다른 위치로 옮겨 같은 예측이 생성되는지 확인
(
  set -e
  hidden=$(mktemp -d)
  truth="$run/private/demo/ground_truth.json"
  trap 'mv -- "$hidden/ground_truth.json" "$truth"; rmdir "$hidden"' EXIT
  mv -- "$truth" "$hidden/ground_truth.json"
  poc/search-blind "$run/demo/mix.wav" "$run/library/catalog.npz" "$run/demo/predictions-recheck.json"
  cmp "$run/demo/predictions.json" "$run/demo/predictions-recheck.json"
)

# 3. evaluate
python3 poc/evaluate.py --predictions "$run/demo/predictions.json" \
  --truth "$run/private/demo/ground_truth.json" --out "$run/demo/evaluation"

# 원본 ID를 묶음 단위로 제외한 카탈로그를 별도로 만든 뒤 같은 믹스를 검색
python3 poc/catalog.py exclude --catalog "$run/library/catalog.npz" \
  --truth "$run/private/demo/ground_truth.json" --out "$run/library/demo-excluded.npz"
poc/search-blind "$run/demo/mix.wav" "$run/library/demo-excluded.npz" "$run/demo/predictions-excluded.json"
python3 poc/evaluate.py --excluded --predictions "$run/demo/predictions-excluded.json" \
  --truth "$run/private/demo/ground_truth.json" --out "$run/demo/evaluation-excluded"

# 검색 코드와 전체 후보 카탈로그를 고정한 뒤 두 번째 곡을 생성·검색·평가
sha256sum poc/audio.py poc/search.py poc/search-blind "$run/library/catalog.npz" > "$run/search-frozen.sha256"
python3 poc/make_demo.py --inventory "$run/library/inventory.json" \
  --seed 907 --mix-dir "$run/holdout" --truth "$run/private/holdout/ground_truth.json"
poc/search-blind "$run/holdout/mix.wav" "$run/library/catalog.npz" "$run/holdout/predictions.json"
sha256sum -c "$run/search-frozen.sha256"
python3 poc/evaluate.py --predictions "$run/holdout/predictions.json" \
  --truth "$run/private/holdout/ground_truth.json" --out "$run/holdout/evaluation"

# A/B 렌더링
for track in demo holdout; do
  python3 poc/listen.py --mix "$run/$track/mix.wav" \
    --predictions "$run/$track/predictions.json" --samples "$samples" --out "$run/$track/ab"
done
python3 poc/listen.py --mix "$run/demo/mix.wav" --predictions "$run/demo/predictions-excluded.json" \
  --samples "$samples" --out "$run/demo/ab-excluded"
```

스네어가 없어서 클랩으로 편곡한 경우 A/B 명령에 `--parts Kick Clap Hi-hat`을 추가합니다. 카탈로그에 한 후보만 있는 파트도 재생할 수 있으며, 평가는 그 파트를 검색 실적에서 제외합니다.

## 검색 방식과 검증 범위

- 카탈로그는 어택을 맞추고 볼륨을 정규화한 24 kHz 모노를 분석합니다. 앞뒤 무음 처리를 거친 정규화 PCM을 해시하여 동일한 오디오를 한 후보로 묶었고, 라이브러리에서 별칭 한 개를 발견했습니다. 압축 재인코딩 등으로 파형이 달라진 복사본까지 묶는 지문은 구현 범위 밖입니다.
- 검색기는 악기별 대역에서 로그 RMS 증가로 타격 후보를 검출합니다. 한 타격 시각에서 여러 파트가 검출될 수 있습니다. 다른 파트 대역이 함께 강할 때 해당 이벤트의 가중치를 낮춥니다. 여러 타격의 저역 보강 로그 멜 스펙트럼과 감쇠 곡선으로 거리 순위를 계산하고, 반복해서 높은 대역 제한 파형 상관을 보이는 후보에 보너스를 줍니다. 점수는 낮을수록 좋은 상대 거리입니다.
- `search-blind`는 작업 디렉터리에 믹스와 색인만 마운트합니다. 별도 위치의 읽기 전용 엔진 두 파일과 시스템 실행 환경을 사용합니다. 색인에는 후보 ID·분류·상대 경로·오디오 특징만 들어갑니다. A/B 연주는 예측이 저장된 뒤 별도의 프로세스에서 원본 후보 라이브러리를 읽습니다.
- 기준곡과 검증곡에서 사용 샘플이 모두 1위였습니다. 검증곡 하이햇은 65회 중 63회가 ±30 ms 이내에서 일치했습니다. 평가 후 확인한 두 누락 시점에는 하이햇 대역에서 초기 검출이 있었고, 최종 이벤트 선별 과정에서 빠졌습니다. 원본 제외 실험에서는 스네어와 하이햇의 타격 오검출과 누락이 늘었습니다. [검증 기록](../outputs/sine-poc/verification.json)
- 후보 카탈로그에는 클랩도 들어 있어 검색 JSON은 클랩 가설을 함께 반환할 수 있습니다. 순위표의 실적은 실제 편곡에 사용한 파트 기준이며, 대역 중첩에서 생긴 오검출은 타격 수에 드러납니다. 두 곡에서 사용한 원샷은 피치 변조와 리버브 없이 섞었습니다. 결과는 이 조건에서의 두 곡에 해당합니다.

## 브라우저에서 실제 샘플과 1위 듣기

[샘플 검색 리뷰 열기](../outputs/sine-poc/review/index.html). 기본 화면은 검증곡입니다. 파트를 선택하면 원곡 믹스, 실제 타격과 게인으로 복원한 파트, 검색 타이밍으로 연주한 파트, 실제 원샷과 1위 원샷을 비교할 수 있습니다. 타임라인을 누르면 곡의 해당 시점으로 이동합니다.

```bash
python3 poc/build_review.py --run outputs/sine-poc --out outputs/sine-poc/review
```

리뷰는 저장된 예측과 정답표를 검색 후에 읽습니다. 원본 포함 조건에서는 검색 1위의 WAV 파일 해시를 실제 파일과 대조하고, 1위 원샷을 정답 타격·게인·팬으로 다시 연주해 독립적으로 렌더링한 반주와 더합니다. 기준곡과 검증곡 모두 재합성한 믹스와 기존 WAV의 최대 차이가 16비트 PCM 1단계였습니다.

## Heads Up · 정답표 없는 검색과 정밀 비교

[Heads Up 분석 열기](../outputs/sine-poc/heads-up-review/index.html). 오른쪽 목록은 악기별 전체 검색 순위입니다. 후보를 클릭하거나 ↑·↓를 누르면 해당 WAV가 재생됩니다. 악기별 상위 세 후보에 대해 동일한 검출 타격을 시간 기준으로 삼아 정밀 비교합니다. 초기 순위는 이전 PoC 검색기가 계산하고, 상세 분석은 순위에 별도로 붙입니다.

```bash
run="$PWD/outputs/sine-poc"
mix="/home/w-323/Downloads/Heads Up - reference 4 bars.wav"
mkdir -p "$run/heads-up"
poc/search-blind "$mix" "$run/library/catalog.npz" "$run/heads-up/predictions.json"
OPENBLAS_NUM_THREADS=1 python3 poc/build_mir.py --mix "$mix" \
  --predictions "$run/heads-up/predictions.json" --inventory "$run/library/inventory.json" \
  --out "$run/heads-up-review" --title 'Heads Up'
```

- **파형** · 공통 검출 시각의 ±25 ms 안에서 대역 필터링한 후보의 정규화 상관을 최대로 만드는 위치를 찾습니다. 개별 타격은 부호가 있는 상관을, 여러 타격의 요약은 상관 절댓값 중앙값을 표시합니다. 전대역 상관도 계산해 킥의 저역만 맞는 경우를 구분할 수 있습니다.
- **스펙트럼 거리** · 48 kHz에서 10.7·21.3·42.7 ms Hann 창을 사용합니다. 5 ms 간격으로 이동하며 악기 대역에서 작은 성분을 제외한 로그 크기 오차와 스펙트럼 수렴 오차 `||A-B|| / ||A||`를 계산합니다. 후보의 레벨은 비교 구간에 대해 한 번만 맞춥니다. 두 오차 모두 낮을수록 가깝습니다.
- **시간·주파수 지도** · 42.7 ms 창으로 얻은 전대역 STFT를 고정 주파수 구간별 전력으로 합산합니다. 각 5 ms 열에서 동일 스케일의 원곡과 후보를 표시하고, 차이 지도에는 후보−원곡을 dB로 표시합니다. 두 신호 모두 표시 기준 아래인 셀은 비워 둡니다. 창들이 겹치므로 인접 열은 일부 오디오를 공유합니다.
- **검증 범위** · 이 입력은 정답표가 없는 스테레오 믹스입니다. 상관과 스펙트럼 거리는 타격과 원샷 후보가 얼마나 일치하는지 설명합니다. 반주, 다른 드럼, 피치 변화, 이펙트의 영향을 받을 수 있습니다. [동일 음원·2 ms 지연·대체음 검증](../outputs/sine-poc/heads-up-review/measurement-checks.json)

별도 WAV 두 개를 비교할 때는 `python3 poc/similarity.py reference.wav candidate.wav --out results.json`을 실행합니다. 이 명령은 원샷 400 ms를 기본으로 비교하고, 어택 정렬 후 ±6 ms를 탐색합니다.

## Heads Up · 드럼 스템을 먼저 분리

[드럼 스템 검색](../outputs/sine-poc/heads-up-demucs-review/index.html) · [원곡 믹스 검색](../outputs/sine-poc/heads-up-review/index.html) · [분리된 드럼 WAV](../outputs/sine-poc/heads-up-demucs/drums.wav) · [같은 후보·같은 타격 시점의 비교](../outputs/sine-poc/heads-up-demucs/comparison.json)

TorchAudio의 Hybrid Demucs `HDEMUCS_HIGH_MUSDB_PLUS`로 44.1 kHz 스테레오 드럼 스템을 분리합니다. 킥·스네어·클랩·하이햇별 타격 검출과 후보 순위는 이후의 SINE 검색 단계에서 계산합니다. 두 검색 조건은 같은 색인과 검색 코드를 사용합니다. 오디오는 PC에서 처리하고 최초 실행에서는 패키지와 공개 가중치를 다운로드합니다.

```bash
run="$PWD/outputs/sine-poc"
source_mix="/home/w-323/Downloads/Heads Up - reference 4 bars.wav"
python3 -m venv --system-site-packages "$run/separator-venv"
"$run/separator-venv/bin/python" -m pip install --index-url https://download.pytorch.org/whl/cpu \
  'torch==2.8.0+cpu' 'torchaudio==2.8.0+cpu'
export TORCH_HOME="$run/model-cache"
"$run/separator-venv/bin/python" poc/separate_drums.py "$source_mix" --out "$run/heads-up-demucs/drums.wav"
poc/search-blind "$run/heads-up-demucs/drums.wav" "$run/library/catalog.npz" "$run/heads-up-demucs/predictions.json"
OPENBLAS_NUM_THREADS=1 python3 poc/build_mir.py --mix "$run/heads-up-demucs/drums.wav" \
  --predictions "$run/heads-up-demucs/predictions.json" --inventory "$run/library/inventory.json" \
  --out "$run/heads-up-demucs-review" --source-label 'Hybrid Demucs 드럼 스템' \
  --comparison "$run/heads-up-review/index.html"
OPENBLAS_NUM_THREADS=1 python3 poc/build_mir.py --mix "$source_mix" \
  --predictions "$run/heads-up/predictions.json" --inventory "$run/library/inventory.json" \
  --out "$run/heads-up-review" --comparison "$run/heads-up-demucs-review/index.html"
```

[정답을 아는 검증곡의 분리 후 평가](../outputs/sine-poc/holdout-demucs/evaluation.md)에서도 세 원샷이 각각 1위였습니다. Heads Up의 전후 후보 변화와 파형 상관은 정답을 모르는 상태에서 관찰한 결과입니다.

## See Parts of You · 전체 후보 정밀 비교

`See Parts of You (Minimal Mix) (Instrumental) [4824 wav].wav`의 전체 길이 271.54초를 Hybrid Demucs로 분리한 뒤 드럼 스템을 검색했습니다. 정답표 없이 이전 실험과 동일한 카탈로그와 검색기를 사용했습니다. 현재 검색은 한 악기당 강한 검출 시각을 최대 140개 사용합니다. 정밀 비교에서는 파트마다 같은 대표 타격 최대 6개를 모든 후보에 적용합니다.

```bash
run="$PWD/outputs/sine-poc"
mix="/home/w-323/Downloads/See Parts of You (Minimal Mix) (Instrumental) [4824 wav].wav"
export TORCH_HOME="$run/model-cache" OPENBLAS_NUM_THREADS=1
"$run/separator-venv/bin/python" poc/separate_drums.py "$mix" --out "$run/see-parts-demucs/drums.wav"
poc/search-blind "$run/see-parts-demucs/drums.wav" "$run/library/catalog.npz" "$run/see-parts-demucs/predictions.json"
python3 poc/build_mir.py --mix "$run/see-parts-demucs/drums.wav" \
  --predictions "$run/see-parts-demucs/predictions.json" --inventory "$run/library/inventory.json" \
  --out "$run/see-parts-demucs-review" --title 'See Parts of You' \
  --source-label 'Hybrid Demucs 드럼 스템' --live-url http://127.0.0.1:8765/see-parts-demucs-review/
python3 poc/serve_mir.py --review "$run/see-parts-demucs-review" --port 8765
```

[전체 후보 리뷰 열기](http://127.0.0.1:8765/see-parts-demucs-review/). 로컬 리뷰에서 후보를 고르면 파형과 스펙트로그램이 계산됩니다. 정적 HTML은 상위 3개 정밀 비교를 미리 포함하며, 로컬 리뷰가 열려 있으면 해당 화면으로 이동하는 링크를 표시합니다. 로컬 리뷰는 127.0.0.1에만 열립니다.

## 드럼 원샷 변형·레이어링 강건성

같은 원샷과 편곡에서 어택·꼬리 트리밍, 피치 유지 시간 늘이기·줄이기, 길이 유지 ±3반음, 스네어·클랩 레이어, 복합 편집을 만듭니다. 클랩·스네어 비율은 변형 후 첫 120 ms RMS 기준입니다. 레이어는 동일한 타격 그룹에 속한 별도 원샷 ID 두 개로 기록합니다.

```bash
run="$PWD/outputs/sine-poc"
OPENBLAS_NUM_THREADS=1 python3 poc/augmentation_benchmark.py \
  --inventory "$run/library/inventory.json" --catalog "$run/library/catalog.npz" \
  --out "$run/augmentation" --rubberband "$(command -v rubberband)"
```

Ubuntu에서는 Rubber Band CLI가 필요합니다. 이 PC의 실행에서는 Ubuntu 패키지를 출력 폴더의 `augmentation-tools`에 풀었으며, `--rubberband "$run/augmentation-tools/usr/bin/rubberband"`와 `LD_LIBRARY_PATH="$run/augmentation-tools/usr/lib/x86_64-linux-gnu"`를 사용했습니다.

[조건별 Top 1·Top 3와 레이어 쌍 적중률](../outputs/sine-poc/augmentation/summary.md) · [프로토콜](../outputs/sine-poc/augmentation/protocol.json) · [곡별 결과](../outputs/sine-poc/augmentation/results.json)

95%는 실제 원샷 Top 3 회수율의 목표입니다. 합성 믹스와 단일 원샷의 원시 상관 절댓값과는 별개입니다. 레이어 조건에서는 각 원샷의 회수율과 두 원샷을 동시에 찾은 비율을 함께 봅니다. 이 실험은 원본이 후보에 들어 있는 조건을 비교합니다.
