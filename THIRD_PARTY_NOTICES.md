# Third-party licenses and attribution

DTF Layout's own source is MIT licensed in [LICENSE](LICENSE).
The optional **Improve with AI** button dynamically downloads third-party open-source libraries and a model; these are not included in the Git repository.

## BiRefNet Lite segmentation model (MIT)

- Authors and original research: ZhengPeng and collaborators.
- Model source: https://github.com/ZhengPeng7/BiRefNet
- ONNX export: https://huggingface.co/onnx-community/BiRefNet_lite-ONNX
- Model license: **MIT** (reported by model repository).
- Copyright (c) **2024 ZhengPeng**, as in the original project's LICENSE.

MIT License

Copyright (c) 2024 ZhengPeng

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

## Transformers.js (Apache 2.0)

- Library: https://github.com/huggingface/transformers.js
- Package: https://www.npmjs.com/package/@huggingface/transformers
- Version pinned at runtime: **3.8.1**
- License: **Apache License, Version 2.0**
- Full license terms: https://www.apache.org/licenses/LICENSE-2.0

This library downloads the model's weights and runs them in the browser. No hosted per-image inference API is used.

## Practical costs

The application remains free with no subscription or developer API key.
**AI model downloads use the user's internet/mobile data** (approximately 115 MB for fp16 model weights plus supporting files on first use).
Low-memory phones may not support the model. In those cases, solid-background removal and the manual eraser/restore controls remain available without AI.

Uploaded image data is **not** transmitted to Hugging Face, jsDelivr, or the DTF application's server for processing; only model/library files are fetched when the user chooses AI.
