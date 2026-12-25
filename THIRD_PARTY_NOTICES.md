# Third-party credits and licenses

This DTF Layout application is [MIT-licensed](LICENSE). It makes no paid API calls. Optional AI background removal loads the following components **only after the user approves a download**:

## ISNet int8 background segmentation model — Apache-2.0

- Model source: [chenjindu/isnet-web](https://huggingface.co/chenjindu/isnet-web), an int8 ONNX model based on [ISNet / Highly Accurate Dichotomous Image Segmentation](https://github.com/xuebinqin/DIS).
- License: **Apache License, Version 2.0**, as declared in the model card and ISNet source.
- Model size: approximately **47 MB** across three model files.
- Full terms: https://www.apache.org/licenses/LICENSE-2.0

## ONNX Runtime Web — MIT

- Library: https://github.com/microsoft/onnxruntime
- Version: **1.22.0**, loaded from jsDelivr only when AI is requested.
- License: **MIT**, with applicable Microsoft copyrights and notices.
- Full notices: https://github.com/microsoft/onnxruntime/blob/main/LICENSE

## Privacy and cost

The chosen image is decoded and processed **inside the user's browser**. It is not sent to a hosted image-processing API or stored on the DTF hosting server. The browser requests only publicly available model and library files from Hugging Face and jsDelivr.

The first optional AI use downloads roughly 47 MB of model weights plus runtime code/WASM. This uses the user's own internet/mobile data. Older phones may be too slow or memory-constrained. The plain-color removal and manual erase/restore brush continue to work without any AI model download. Local cache retention depends on browser storage and privacy settings.

No cloud API key, subscription or non-commercial-only proprietary model is required.
