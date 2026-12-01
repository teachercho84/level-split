# 조 선생님 웹앱 디자인 가이드 (페리윙클 연보라)

새 웹을 만들 때 모든 앱이 같은 느낌이 나도록 정리한 기준이다. 실제 값은 `design-tokens.css`에 있고, 이 문서는 그 값을 어떻게 쓰는지 설명한다.

## 한 줄 요약
푸른기가 도는 연보라(페리윙클)를 고유색으로, 옅은 라벤더 배경 위에 흰 카드를 올리고, 글꼴은 Pretendard를 쓴다. 다크 모드를 지원한다.

## 새 웹에서 쓰는 법
1. `design-tokens.css`와 `PretendardVariable.woff2`(현재 `vendor/`)를 새 프로젝트로 복사한다.
2. HTML에서 `design-tokens.css`를 먼저 불러온다. 앱 전용 CSS는 그 뒤에 쓴다.
3. 색은 항상 `var(--…)`로만 쓴다. 16진수 색을 직접 쓰지 않는다. 파란색이나 보라색을 새로 만들지 않는다.
4. `<link rel="icon">`용 파비콘은 `assets/favicon.svg`를 보고 배경 `#9FAAF0`, 도형 `#1B1F4D` 규칙을 따라 만든다.

## 색
| 토큰 | 라이트 | 다크 | 쓰는 곳 |
|---|---|---|---|
| `--bg` | #E9ECFC | #12141F | 페이지 배경 |
| `--paper` | #FFFFFF | #1A1D2C | 카드 배경 |
| `--ink` | #1C2033 | #EAEDF8 | 본문 글자 |
| `--ink-soft` | #62688E | #A3A9C4 | 보조 글자 |
| `--line`, `--line-soft` | #D0D6F2, #E1E5F8 | #2E334B, #232739 | 테두리, 표 줄 |
| `--accent` | #9FAAF0 | #B0B9F4 | 주 버튼, 포커스 링, 활성 표시 |
| `--accent-ink` | #1B1F4D | #12141F | `--accent` 위의 글자 |
| `--accent-strong` | #3F4AA8 | #C9CFF8 | 강조 글자, 링크, 숫자 |
| `--accent-soft` | #DCE1F9 | #272C4C | 태그, 안내 배너, 호버 |
| `--flat` | #EEF0FC | #222639 | 표 머리글, 보조 버튼 |
| `--danger`, `--ok` | 빨강, 초록 | 밝은 빨강, 밝은 초록 | 오류, 성공 (고유색과 섞지 않음) |

### 색 쓰기 규칙 (중요)
- **밝은 연보라 위에는 흰 글자를 쓰지 않는다.** 대비가 모자라서 `--accent` 위에는 항상 `--accent-ink`를 쓴다.
- **`--accent-strong`은 글자용이다.** 배경에 쓰면 `--accent-ink` 글자가 안 보인다. (이 앱에서 실제로 겪은 문제)
- 노란색(수행 태그 등)처럼 의미를 구분하는 색은 따로 두고, 고유색과 섞지 않는다.
- 새 색 조합을 만들면 글자 대비가 4.5:1 이상인지 확인한다. 기존 조합은 모두 통과했다.

## 글꼴과 크기
- 글꼴: Pretendard(가변), 대체로 시스템 한글 글꼴. 줄 간격 1.55.
- 페이지 제목 1.65rem, 굵기 650, 자간 -0.015em. 카드 제목 1rem, 굵기 650.
- 본문 0.9~0.95rem, 보조 설명은 `--ink-soft`.

## 모양
- 카드: 흰 배경, 1px `--line` 테두리, 반경 12px, 얇은 그림자, 안쪽 여백 18px 20px.
- 버튼: 반경 8px, 굵기 600. 종류는 주(`btn-primary`), 보조(`btn-flat`), 조용한(`btn-quiet`), 큰 버튼(`btn-large`).
- 태그: 알약 모양, `--accent-soft` 배경에 `--accent-strong` 글자.
- 안내 배너: 반경 10px. 정보는 `--accent-soft`, 오류는 `--danger-soft`.
- 포커스: `:focus-visible`에 2px `--accent` 윤곽선. 입력창 포커스는 테두리 `--accent`에 3px `--accent-soft` 번짐.
- 페이지 폭: 본문 최대 960px, 가운데 정렬.

## 다크 모드
`prefers-color-scheme: dark`를 따르고, `data-theme="light"`를 주면 강제로 라이트가 된다. 다크에서는 강조색이 더 밝아지고 `--accent-ink`가 어두워지는 것이 정상이다.

## 기준 구현
이 디자인의 실제 모습은 이 폴더의 `css/style.css`와 `index.html`이다.
