"""Teacher candidates (REVISION_V2 section 4). Only Apache-2.0 weights:
  qwen_edit      Qwen/Qwen-Image-Edit (Apache 2.0), ~20 B; quantised to fit a 24 GB 4090
  flux_schnell   black-forest-labs/FLUX.1-schnell (Apache 2.0), masked inpainting
NOT allowed: FLUX.1-dev / Kontext-dev, SD 1.5 / SDXL, anything trained on FFHQ.
Models load lazily and one at a time (free_gpu() between teachers).

Both methods return an image of the same size as the input crop. The pipeline composites the
result back through the nose mask, so a teacher can never change pixels outside the mask.
"""
from __future__ import annotations
import gc
import os
import time
from PIL import Image

QWEN_ID = os.environ.get("QWEN_EDIT_ID", "Qwen/Qwen-Image-Edit")
FLUX_ID = os.environ.get("FLUX_ID", "black-forest-labs/FLUX.1-schnell")
QWEN_QUANT = os.environ.get("QWEN_QUANT", "nf4")  # nf4 | 8bit | none (none needs > 24 GB)
QWEN_STEPS = int(os.environ.get("QWEN_STEPS", "30"))


def free_gpu():
    import torch
    gc.collect()
    torch.cuda.empty_cache()
    torch.cuda.reset_peak_memory_stats()


def peak_vram_gb() -> float:
    import torch
    return torch.cuda.max_memory_allocated() / 1e9


class Teacher:
    name = "base"
    side = 1024  # crop is resized to side x side for the model, then back

    def load(self): ...
    def unload(self): ...

    def run(self, image: Image.Image, mask: Image.Image, prompt: str, negative: str,
            method: str, seed: int) -> Image.Image:
        raise NotImplementedError


class QwenEdit(Teacher):
    name = "qwen_edit"
    side = 1024

    def load(self):
        import torch
        from diffusers import QwenImageEditPipeline, BitsAndBytesConfig as DBnB, QwenImageTransformer2DModel
        from transformers import BitsAndBytesConfig as TBnB, Qwen2_5_VLForConditionalGeneration
        kw = {"torch_dtype": torch.bfloat16}
        tr_kw, te_kw = {}, {}
        if QWEN_QUANT == "nf4":
            tr_kw["quantization_config"] = DBnB(load_in_4bit=True, bnb_4bit_quant_type="nf4",
                                                bnb_4bit_compute_dtype=torch.bfloat16)
            te_kw["quantization_config"] = TBnB(load_in_4bit=True, bnb_4bit_quant_type="nf4",
                                                bnb_4bit_compute_dtype=torch.bfloat16)
        elif QWEN_QUANT == "8bit":
            tr_kw["quantization_config"] = DBnB(load_in_8bit=True)
            te_kw["quantization_config"] = TBnB(load_in_8bit=True)
        transformer = QwenImageTransformer2DModel.from_pretrained(
            QWEN_ID, subfolder="transformer", torch_dtype=torch.bfloat16, **tr_kw)
        text_encoder = Qwen2_5_VLForConditionalGeneration.from_pretrained(
            QWEN_ID, subfolder="text_encoder", torch_dtype=torch.bfloat16, **te_kw)
        self.pipe = QwenImageEditPipeline.from_pretrained(
            QWEN_ID, transformer=transformer, text_encoder=text_encoder, **kw)
        self.pipe.enable_model_cpu_offload()

    def unload(self):
        self.pipe = None
        free_gpu()

    def run(self, image, mask, prompt, negative, method, seed):
        import torch
        g = torch.Generator("cuda").manual_seed(seed)
        out = self.pipe(image=image.resize((self.side, self.side)), prompt=prompt,
                        negative_prompt=negative or " ", num_inference_steps=QWEN_STEPS,
                        true_cfg_scale=4.0, generator=g).images[0]
        return out.resize(image.size, Image.LANCZOS)


class FluxSchnellInpaint(Teacher):
    name = "flux_schnell"
    side = 768

    def load(self):
        import torch
        from diffusers import FluxInpaintPipeline
        self.pipe = FluxInpaintPipeline.from_pretrained(FLUX_ID, torch_dtype=torch.bfloat16)
        self.pipe.enable_model_cpu_offload()

    def unload(self):
        self.pipe = None
        free_gpu()

    def run(self, image, mask, prompt, negative, method, seed):
        import torch
        g = torch.Generator("cuda").manual_seed(seed)
        s = self.side
        strength = 0.55 if method == "B" else 0.92  # B keeps the warped shape, A must invent it
        out = self.pipe(prompt=prompt, image=image.resize((s, s)),
                        mask_image=mask.resize((s, s)).convert("L"), height=s, width=s,
                        strength=strength, num_inference_steps=4, guidance_scale=0.0,
                        max_sequence_length=256, generator=g).images[0]
        return out.resize(image.size, Image.LANCZOS)


TEACHERS = {"qwen_edit": QwenEdit, "flux_schnell": FluxSchnellInpaint}


def timed(fn, *a, **k):
    """Runs fn, returns (result, seconds). Resets the CUDA peak counter first, so
    peak_vram_gb() afterwards is the peak of this call only."""
    import torch
    torch.cuda.synchronize()
    torch.cuda.reset_peak_memory_stats()
    t = time.perf_counter()
    r = fn(*a, **k)
    torch.cuda.synchronize()
    return r, time.perf_counter() - t
