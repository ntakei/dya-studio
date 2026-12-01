# ファームウェア編集

## 範囲・根拠

- 種別: ページ。
- 入口と利用者: `/firmware-editor`。接続前の SplashScreen の standalone link と直接 URL。キーボード接続は不要で、対象は keypad-duo の設定リポジトリを使う単一ユーザー。
- 確認: 2026-12-02、コード確認のみ（UI 実測は未実施。File System Access API の実機書き込みを含む）。
- 関連仕様: route と standalone 例外は[共通画面](../modules/app-shell.md)、runtime の macro/combo 編集（接続必須）とは別機能であり[キーマップ](keymap.md) / [runtime editors](macro-combo.md) と対象を混同しない。

| 根拠 | ソース / symbol                                                                                                                                                                               |
| ---- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| S1   | [FirmwareEditorPage](../../../src/pages/FirmwareEditorPage.tsx): `FirmwareEditorPage`, `FIRMWARE_EDITOR_PATH`                                                                                 |
| S2   | [keymapFile](../../../src/lib/firmwareEditor/keymapFile.ts): `parseKeymapFile`, `serializeKeymapFile`, `validateDefinitions`                                                                  |
| S3   | [github](../../../src/lib/firmwareEditor/github.ts): `fetchKeymapFile`, `commitKeymapFile`, `listWorkflowRuns`, `getWorkflowRun`, `downloadFirmwareArtifact`, `loadStoredToken`, `storeToken` |
| S4   | [flash](../../../src/lib/firmwareEditor/flash.ts): `writeUf2ToBootloaderDrive`, `downloadUf2`, `isFlashSupported`                                                                             |
| S5   | [config](../../../src/lib/firmwareEditor/config.ts): `CONFIG_REPO_FULL_NAME`, `KEYMAP_FILE_PATH`, `PAT_STORAGE_KEY`                                                                           |
| S6   | [App](../../../src/App.tsx): `onFirmwareEditor` の gate 例外、[SplashScreen](../../../src/components/SplashScreen.tsx): `onShowFirmwareEditor` link                                           |
| S7   | [keymapFile tests](../../../src/lib/firmwareEditor/__tests__/keymapFile.test.ts), [github tests](../../../src/lib/firmwareEditor/__tests__/github.test.ts)                                    |

## 機能要求

| ID     | できるべきこと                                                                                        | 出典・確度                                       |
| ------ | ----------------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| FE-R01 | キーボード未接続で、設定リポジトリの keymap.keymap にあるマクロ・タップダンス・コンボ定義を編集できる | 明示要求（2026-12-02、本人）                     |
| FE-R02 | 編集はレイヤーのキー割り当てを一切変えず、定義ブロックだけを差し替えてコミットする                    | 明示要求（同上）                                 |
| FE-R03 | コミット後、GitHub Actions のビルド完了を待ち、成果物の左右 UF2 をブラウザで取得できる                | 明示要求（同上）                                 |
| FE-R04 | Chrome から NRF52BOOT ドライブへ UF2 を直接書き込める。書けない環境ではダウンロードで代替できる       | 明示要求（同上）。直接書き込みの実機成立は未検証 |
| FE-R05 | 認証は fine-grained PAT の画面入力のみとし、トークンをコードやリポジトリに含めない                    | 明示要求（同上）                                 |

## 前提・状態

- route は AppContent の connection gate より前で return され、path は `/firmware-editor` のまま維持される（S6）。SplashScreen の link は App.tsx が prop を渡した場合だけ表示される。
- 対象リポジトリとファイルは固定: `ntakei/keypad-duo-zmk-config` の `config/keymap.keymap`（S5）。汎用化はしない。
- PAT が localStorage に保存済みなら mount 時に自動で読み込む。未保存なら設定カードのみで、編集 UI は出ない。
- 公開ページの metadata / sitemap には載せない。PAT を扱う作業ページであり、[SHELL-018–020](../modules/app-shell.md) の公開文書の母集団には含めない判断（2026-12-02）。

| 状態        | 見分け方                                                                    | 保存・副作用                                         |
| ----------- | --------------------------------------------------------------------------- | ---------------------------------------------------- |
| 未認証      | トークン未保存。設定カードのみ表示                                          | なし                                                 |
| loading     | `Loading the keymap…`                                                       | GitHub へ GET のみ                                   |
| ready       | 定義の編集カードと Build が表示                                             | 編集はブラウザ内 state のみ。GitHub は未変更         |
| load error  | 赤い alert に API のエラー文と `Retry`                                      | 入力した編集は存在しない（読込前）                   |
| building    | Build ボタン無効、段階文言（コミット中／開始待ち／ビルド中／取得中）        | コミット済み。以後の失敗でも GitHub 側は巻き戻らない |
| flash ready | `Write firmware` 節と左右の書込み・ダウンロードボタン                       | UF2 はメモリ上のみ。再読込で失われる                 |
| build error | Build 節の下に赤字で表示。run が判明していれば `Open the workflow run` link | 編集内容は保持され、再 Build できる                  |

## 現行の機能仕様

| ID     | 前提 → 操作                                                                                                  | 観測できる結果                                                                                                                                                                    | 保存範囲・副作用                                                                  | 根拠     |
| ------ | ------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- | -------- |
| FE-001 | `/firmware-editor` を直接開く                                                                                | standalone page、Back、LanguageToggle、設定カード。接続 UI は出ない                                                                                                               | connection を開始しない。Back は `/` を push                                      | S1/S6    |
| FE-002 | 設定カードで PAT を入力し `Save token`                                                                       | トークンを localStorage `dya-studio-firmware-editor-pat` に保存し、直ちに keymap を読み込む                                                                                       | 保存先はこのブラウザの localStorage のみ。送信先は api.github.com のみ            | S3/S5    |
| FE-003 | `Clear token`                                                                                                | 保存トークンと入力欄を消し、編集 UI を閉じて未認証状態に戻る                                                                                                                      | localStorage から削除。GitHub 側の変更なし                                        | S1/S3    |
| FE-004 | 読込成功                                                                                                     | `Macros` / `Tap dances` / `Combos` の各節に現在の定義が表示される。マクロ・タップダンス以外の behavior は「その他のビヘイビアはそのまま保持されます」として名前だけ表示し編集不可 | なし                                                                              | S1/S2    |
| FE-005 | マクロのステップ、wait-ms / tap-ms を編集                                                                    | ステップはカンマ区切りのキーコード列（例 `T, E, LS(A)`）として保持される                                                                                                          | ブラウザ内 state のみ                                                             | S1/S2    |
| FE-006 | タップダンスのタップ回数ごとの割り当て、tapping-term-ms を編集                                               | 先頭が1回タップ、以降が2回目以降として保持される                                                                                                                                  | 同上                                                                              | S1/S2    |
| FE-007 | コンボのキー位置を50キーのグリッド（layer_0 のラベル表示）から複数選択し、結果キーコードと timeout-ms を編集 | 選択位置は昇順に保持され、選択中は強調表示される                                                                                                                                  | 同上                                                                              | S1/S2    |
| FE-008 | 定義の追加・削除                                                                                             | 空の定義が末尾に追加される／対象定義が一覧から消える                                                                                                                              | GitHub は Build まで未変更                                                        | S1       |
| FE-009 | `Build firmware`（バリデーション通過時）                                                                     | keymap.keymap の定義ブロックだけを差し替えてコミットし、Actions の完了を5秒間隔で最大15分ポーリング、成功後に成果物 zip から左右 UF2 を取り出す                                   | GitHub へ commit（巻き戻しなし）。レイヤー部はバイト単位で不変（S7 の往復テスト） | S1/S2/S3 |
| FE-010 | `Build firmware`（バリデーション不通過時）                                                                   | 赤い alert に定義名と理由の一覧。名前の重複・不正な名前・空のステップ・不正なキーコード・2つ未満のキー位置・範囲外の位置・不正な数値を区別する                                    | コミットしない                                                                    | S1/S2    |
| FE-011 | ビルド成功後 `Write left` / `Write right`                                                                    | ドライブ選択ダイアログを開く。INFO_UF2.TXT があり内容に `UF2` を含む場合だけ書き込む                                                                                              | 書き込んだ側のキーボードはブートローダが再起動させる                              | S1/S4    |
| FE-012 | 書き込みの close でエラー                                                                                    | 成功として扱い、その旨の文言を表示する（ドライブ消失＝再起動とみなす）                                                                                                            | 再試行は促さない                                                                  | S4       |
| FE-013 | `Download left UF2` / `Download right UF2`                                                                   | UF2 ファイルをダウンロード保存する（手動コピー用 fallback）                                                                                                                       | ブラウザのダウンロードのみ                                                        | S4       |
| FE-014 | File System Access API 非対応ブラウザ                                                                        | 書き込みボタンは無効になり、手動コピーを案内する文言を表示。ダウンロードは可能                                                                                                    | なし                                                                              | S1/S4    |
| FE-015 | ビルド成功直後                                                                                               | 最新の keymap を再取得して sha と編集内容をコミット済みの状態へ同期する                                                                                                           | 次回 Build の sha 競合を防ぐ。再取得失敗時は古い sha のまま（次回競合し得る）     | S1/S3    |

## 代表ユーザーフロー

1. 未接続で SplashScreen の `Firmware editor` link、または `/firmware-editor` を直接開き、接続 UI ではなく設定カードが表示されることを確認する（FE-001）。
2. PAT を作成手順どおりに作って保存し、現在の `test_macro` / `test_td` / `test_combo` が各節に表示されることを確認する（FE-002/004）。
3. マクロのステップを変更し、`Build firmware` を押す。コミット→ビルド中→成功の段階表示を確認し、GitHub 側でレイヤーが変わっていないことを差分で確認する（FE-009）。
4. 左側を電源 OFF + USB で接続し `Write left` で NRF52BOOT を選び、書き込み後にキーボードが再起動することを確認する。右側も同様（FE-011）。実機確認は未実施（未検証を参照）。
5. わざと名前を重複させて Build し、コミットされず理由が表示されることを確認する（FE-010）。
6. ドライブ選択で通常のフォルダを選び、INFO_UF2.TXT がないため書き込まれないことを確認する（FE-011 のエラー）。

## 不変条件

- FE-I01: どの操作でも keymap.keymap のレイヤー部（`keymap { ... }` ブロック）は変更しない。根拠は S2 の差し替え方式と S7 の往復テスト（レイヤー部のバイト一致を検証）。
- FE-I02: トークンは localStorage 以外に保存せず、api.github.com 以外へ送信しない。コード・リポジトリ・コミット内容に含めない（S3/S5）。
- FE-I03: INFO_UF2.TXT の確認が取れないドライブへは書き込まない（S4）。
- FE-I04: 未編集の定義は元の devicetree テキストのまま再出力され、このモジュールが扱わないプロパティを持つ定義も編集対象外として保持される（S2）。

## エラーと復帰

- PAT が無効・権限不足: 読込時に GitHub API のエラー文（例 `GitHub API 401: Bad credentials`）を赤い alert に表示し `Retry` を出す。トークンの作り直しは設定カードの手順に従う。
- ビルド失敗（Actions の conclusion が success 以外）: Build 節に失敗文言と、判明していれば run への link を表示する。コミットは既に GitHub にあるため、定義を直して再 Build すると新しいコミットになる。
- ビルド開始・完了のタイムアウト（15分）: Build 節にエラー表示。編集内容は保持され再 Build できる。GitHub 側で遅れて完了しても、このページは UF2 を自動取得しない。
- ドライブ選択のキャンセル: `Cancelled.` を表示し、状態は書き込み前に戻る。
- INFO_UF2.TXT がない／内容が UF2 でない: 書き込まず、理由を表示する。選び直しが可能。
- localStorage が使えない環境: トークン保存は黙って失敗し、再読込で未認証に戻る（S3 の try/catch）。

## 探索の観点

- 定義が0件・多数件の keymap、behaviors / combos ブロック自体がない keymap での追加。
- 名前変更で既存のキー割り当て（ファームウェア側の参照）が切れる点の確認。名前はビヘイビアの識別子であり、変更すると旧名を割り当てたキーは無効になる。
- ビルド中に Reload / Back / タブ往復をした場合の表示と、GitHub 側コミットの扱い。
- 左右を取り違えた UF2 の書き込み、書き込み中の USB 抜去。
- 狭幅（320px）でコンボのグリッドとカードが操作できるか、言語 en/ja の文言あふれ。

## 既知の受け入れ済み不具合

承認根拠を確認できたものはなし。

## 未解決・未検証

- File System Access API で NRF52BOOT へ実際に書き込めるかは未検証。公開された実測例がなく、駄目なら FE-013 のダウンロード + 手動コピーが正式な代替になる（2026-12-01 の提案時の注意と同じ）。
- UI 実測は未実施。自動テストは S7 の lib テスト（パース/往復/バリデーション、GitHub クライアントのモック）のみで、ページ自体のコンポーネントテストはない。
- マクロのステップは `&kp` のキーコード列だけを編集対象とする。`&mkp` 等を含む既存ステップは未編集の間は保持されるが、ステップ欄を編集すると `&kp` 列として書き直される。
- 定義の名前変更・削除が、キーボード側に保存済みのキー割り当てへ与える影響（旧名参照の扱い）は未検証。
- zh の翻訳は未追加で、英語キーへ fallback する（既存辞書の欠落時と同じ扱い）。
