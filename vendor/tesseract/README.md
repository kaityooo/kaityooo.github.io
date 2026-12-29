# Tesseract.js

聖遺物の画像の読み取り（`js/artifact-reader.js`）で使う、文字認識のライブラリです。配布されているファイルをそのまま置いています。ライセンスは Apache License 2.0（`LICENSE`）です。

| ファイル | 取得元（npm） |
| --- | --- |
| `tesseract.min.js`、`worker.min.js` | tesseract.js 7.0.0 の `dist/` |
| `tesseract-core-simd-lstm.wasm.js` | tesseract.js-core 7.0.0 |
| `jpn.traineddata.gz` | @tesseract.js-data/jpn 1.0.0 の `4.0.0_best_int/` |

- 画像の読み取りを初めて使ったときにだけ、取得されます。
- 合わせて約6MBあるので、「全データを保存」（`data/files.json`）には入れていません。
