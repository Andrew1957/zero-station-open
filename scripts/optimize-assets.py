#!/usr/bin/env python3
"""Rebuild the compact runtime assets from the untouched source assets.

Requires Python 3, Pillow with WebP, and NumPy. Run from any directory.
No downloads, mesh decimation, skeleton edits, or animation resampling occur.
"""
from __future__ import annotations

import gzip
import hashlib
import io
import json
import re
import struct
from pathlib import Path

import numpy as np
from PIL import Image, features

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "assets" / "optimized"
REPORT = ROOT / "docs" / "asset-optimization.json"
SURFACES = [
    ("concrete", "concrete", 4),
    ("asphalt", "asphalt_02", 3),
    ("brick", "brick_wall_001", 3),
    ("rust", "rusty_metal_sheet", 2),
]
COLOR_QUALITY = 88
AUX_QUALITY = 92
NPC_COLOR_QUALITY = 92
AUX_SIZE = 512


def sha(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def encoded(image: Image.Image, quality: int) -> bytes:
    stream = io.BytesIO()
    # An L image becomes equal R/G/B values. No normal channel is put into
    # WebP chroma, and no alpha/premultiplication is involved in the atlas.
    image.save(stream, format="WEBP", quality=quality, method=6)
    return stream.getvalue()


def save_asset(relative: str, data: bytes, mime: str, **extra) -> dict:
    path = OUT / relative
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data)
    return {
        "path": path.relative_to(ROOT).as_posix(),
        "mime": mime,
        "bytes": len(data),
        "gzipBytes": len(gzip.compress(data, compresslevel=9, mtime=0)),
        "sha256": sha(data),
        **extra,
    }


def psnr(reference: np.ndarray, result: np.ndarray) -> float | None:
    mse = float(np.mean((reference.astype(np.float64) - result) ** 2))
    return round(float(10 * np.log10(255 * 255 / mse)), 4) if mse else None


def unit(vectors: np.ndarray) -> np.ndarray:
    lengths = np.linalg.norm(vectors, axis=2, keepdims=True)
    return vectors / np.maximum(lengths, 1e-8)


def angle_errors(reference: np.ndarray, result: np.ndarray) -> dict:
    dot = np.sum(unit(reference) * unit(result), axis=2)
    angle = np.degrees(np.arccos(np.clip(dot, -1, 1)))
    return {
        "meanDegrees": round(float(angle.mean()), 5),
        "p95Degrees": round(float(np.percentile(angle, 95)), 5),
        "maxDegrees": round(float(angle.max()), 5),
    }


def optimize_surface(kind: str, source: str, meters: int) -> tuple[dict, dict]:
    base = ROOT / "assets" / "textures"
    source_paths = {name: base / f"{source}-{name}.jpg" for name in ("map", "normal", "roughness")}
    color = Image.open(source_paths["map"]).convert("RGB")
    color_data = encoded(color, COLOR_QUALITY)
    color_decoded = Image.open(io.BytesIO(color_data)).convert("RGB")
    assert color_decoded.size == color.size == (1024, 1024)
    color_asset = save_asset(f"textures/{kind}-color.webp", color_data, "image/webp", width=1024, height=1024)

    original_normal = np.asarray(Image.open(source_paths["normal"]).convert("RGB"), dtype=np.float32)
    source_vectors = unit(original_normal / 127.5 - 1)
    # Filter the vectors in linear numeric space, then renormalize. A normal
    # map is data, so sRGB/gamma conversion must never be applied here.
    filtered = np.stack([
        np.asarray(Image.fromarray(source_vectors[:, :, channel]).resize((AUX_SIZE, AUX_SIZE), Image.Resampling.LANCZOS))
        for channel in range(3)
    ], axis=2)
    filtered = unit(filtered)
    normal = np.clip(np.rint((filtered + 1) * 127.5), 0, 255).astype(np.uint8)
    roughness = np.asarray(Image.open(source_paths["roughness"]).convert("L").resize((AUX_SIZE, AUX_SIZE), Image.Resampling.LANCZOS))
    atlas = np.concatenate([normal[:, :, 0], normal[:, :, 1], normal[:, :, 2], roughness], axis=1)
    aux_data = encoded(Image.fromarray(atlas), AUX_QUALITY)
    decoded_rgb = np.asarray(Image.open(io.BytesIO(aux_data)).convert("RGB"))
    # The browser must read red (not color-converted luminance) and split the
    # four tiles before creating separate normal and roughness textures.
    decoded = decoded_rgb[:, :, 0]
    rebuilt = np.stack([decoded[:, i * AUX_SIZE:(i + 1) * AUX_SIZE] for i in range(3)], axis=2)
    rebuilt_rough = decoded[:, AUX_SIZE * 3:]
    assert decoded.shape == (AUX_SIZE, AUX_SIZE * 4)
    assert np.max(np.abs(decoded_rgb.astype(np.int16) - decoded_rgb[:, :, 0:1].astype(np.int16))) <= 1
    error = angle_errors(filtered, rebuilt.astype(np.float32) / 127.5 - 1)
    assert error["meanDegrees"] < 2, (kind, error)
    aux_asset = save_asset(
        f"textures/{kind}-aux.webp", aux_data, "image/webp",
        codec="normal-rgb-roughness-gray-atlas", tileSize=AUX_SIZE,
        width=AUX_SIZE * 4, height=AUX_SIZE,
        layout=["normalR", "normalG", "normalB", "roughness"],
        colorSpace="none", readChannel="red",
    )
    runtime = {"meters": meters, "map": color_asset, "aux": aux_asset}
    report = {
        "kind": kind,
        "sourceFiles": {name: {"path": path.relative_to(ROOT).as_posix(), "bytes": path.stat().st_size} for name, path in source_paths.items()},
        "sourceBytes": sum(path.stat().st_size for path in source_paths.values()),
        "optimizedBytes": len(color_data) + len(aux_data),
        "color": {"dimensions": [1024, 1024], "quality": COLOR_QUALITY, "lossy": True, "encodingPsnrDb": psnr(np.asarray(color), np.asarray(color_decoded))},
        "auxiliary": {
            "sourceDimensions": [1024, 1024], "sampleDimensions": [AUX_SIZE, AUX_SIZE],
            "atlasDimensions": [AUX_SIZE * 4, AUX_SIZE], "quality": AUX_QUALITY, "lossy": True,
            "normalFilter": "Normalize source vectors, Lanczos resize each linear vector channel, renormalize, quantize to RGB8",
            "normalEncodingError": error,
            "roughnessEncodingPsnrDb": psnr(roughness, rebuilt_rough),
            "metricScope": "Encoding error at the final 512 resolution, including normal 8-bit quantization; excludes the deliberate spatial downsampling from 1024.",
            "browserDecode": "Decode opaque WebP without color profiles; read red from a 2D canvas, split four horizontal tiles, normalize reconstructed normals, and use NoColorSpace textures.",
        },
    }
    return runtime, report


def read_glb(data: bytes) -> tuple[dict, bytes]:
    magic, version, total = struct.unpack_from("<III", data, 0)
    assert magic == 0x46546C67 and version == 2 and total == len(data)
    json_length, json_type = struct.unpack_from("<II", data, 12)
    assert json_type == 0x4E4F534A
    definition = json.loads(data[20:20 + json_length])
    binary_length, binary_type = struct.unpack_from("<II", data, 20 + json_length)
    assert binary_type == 0x004E4942
    binary = data[28 + json_length:28 + json_length + binary_length]
    return definition, binary


def view_bytes(definition: dict, binary: bytes, index: int) -> bytes:
    view = definition["bufferViews"][index]
    start = view.get("byteOffset", 0)
    return binary[start:start + view["byteLength"]]


def optimize_character() -> tuple[dict, dict]:
    source_path = ROOT / "assets" / "characters" / "responder.glb"
    original = source_path.read_bytes()
    definition, binary = read_glb(original)
    updated = json.loads(json.dumps(definition))
    # The source model uses texture 0 as its normal map and texture 1 for
    # the suit and equipment. Leave the normal image byte-for-byte unchanged to avoid
    # chroma subsampling error and retain the full 1024 px character detail.
    color_indices = {
        material["pbrMetallicRoughness"]["baseColorTexture"]["index"]
        for material in definition["materials"]
        if "baseColorTexture" in material.get("pbrMetallicRoughness", {})
    }
    replaced_views = {}
    image_reports = []
    for texture_index in sorted(color_indices):
        texture = updated["textures"][texture_index]
        image_index = texture.pop("source")
        image_def = updated["images"][image_index]
        source_image_data = view_bytes(definition, binary, image_def["bufferView"])
        source_image = Image.open(io.BytesIO(source_image_data)).convert("RGB")
        image_data = encoded(source_image, NPC_COLOR_QUALITY)
        assert source_image.size == (1024, 1024)
        decoded = Image.open(io.BytesIO(image_data)).convert("RGB")
        replaced_views[image_def["bufferView"]] = image_data
        image_def["mimeType"] = "image/webp"
        texture.setdefault("extensions", {})["EXT_texture_webp"] = {"source": image_index}
        image_reports.append({
            "imageIndex": image_index, "role": "baseColor", "dimensions": [1024, 1024],
            "sourceBytes": len(source_image_data), "optimizedBytes": len(image_data),
            "quality": NPC_COLOR_QUALITY, "lossy": True,
            "encodingPsnrDb": psnr(np.asarray(source_image), np.asarray(decoded)),
        })
    for key in ("extensionsUsed", "extensionsRequired"):
        updated[key] = sorted(set(updated.get(key, []) + ["EXT_texture_webp"]))
    new_binary = bytearray()
    for index, view in enumerate(updated["bufferViews"]):
        while len(new_binary) % 4:
            new_binary.append(0)
        content = replaced_views.get(index, view_bytes(definition, binary, index))
        view["byteOffset"] = len(new_binary)
        view["byteLength"] = len(content)
        new_binary.extend(content)
    updated["buffers"][0]["byteLength"] = len(new_binary)
    while len(new_binary) % 4:
        new_binary.append(0)
    json_data = json.dumps(updated, ensure_ascii=False, separators=(",", ":")).encode()
    json_data += b" " * (-len(json_data) % 4)
    optimized = (
        struct.pack("<III", 0x46546C67, 2, 28 + len(json_data) + len(new_binary))
        + struct.pack("<II", len(json_data), 0x4E4F534A) + json_data
        + struct.pack("<II", len(new_binary), 0x004E4942) + new_binary
    )
    checked, checked_binary = read_glb(optimized)
    for key in ("meshes", "nodes", "skins", "animations", "accessors", "materials"):
        assert definition[key] == checked[key], f"Changed model {key}"
    unchanged_views = 0
    for index in range(len(definition["bufferViews"])):
        if index not in replaced_views:
            assert view_bytes(definition, binary, index) == view_bytes(checked, checked_binary, index)
            unchanged_views += 1
    standard_asset = save_asset("characters/responder.glb", optimized, "model/gltf-binary")
    # The source has one contiguous non-image BIN region followed by images.
    # Shuffle all four byte positions globally to improve gzip compression
    # without changing a single float, joint index, weight, or animation key.
    image_views = {image["bufferView"] for image in checked["images"]}
    geometry_length = min(checked["bufferViews"][i].get("byteOffset", 0) for i in image_views)
    assert geometry_length % 4 == 0
    for i, view in enumerate(checked["bufferViews"]):
        if i not in image_views:
            assert view.get("byteOffset", 0) + view["byteLength"] <= geometry_length
    binary_start = 28 + len(json_data)
    numeric_region = np.frombuffer(optimized[binary_start:binary_start + geometry_length], dtype=np.uint8)
    shuffled = numeric_region.reshape(-1, 4).T.copy().tobytes()
    packed_model = bytearray(optimized)
    packed_model[binary_start:binary_start + geometry_length] = shuffled
    recovered = bytearray(packed_model)
    recovered[binary_start:binary_start + geometry_length] = np.frombuffer(shuffled, dtype=np.uint8).reshape(4, -1).T.copy().tobytes()
    assert bytes(recovered) == optimized
    asset = save_asset(
        "characters/responder.glb-shuffle", bytes(packed_model), "model/gltf-binary",
        codec="byte-shuffle", shuffle={"byteOffset": binary_start, "byteLength": geometry_length, "width": 4},
        decodedSha256=sha(optimized), decodedPath=standard_asset["path"],
    )
    assert asset["gzipBytes"] < standard_asset["gzipBytes"]
    report = {
        "sourcePath": source_path.relative_to(ROOT).as_posix(),
        "sourceBytes": len(original), "optimizedBytes": len(optimized),
        "sourceGzipBytes": len(gzip.compress(original, compresslevel=9, mtime=0)),
        "optimizedStandardGlbGzipBytes": standard_asset["gzipBytes"],
        "optimizedGzipBytes": asset["gzipBytes"],
        "losslessPacking": {
            "codec": "byte-shuffle", "byteOffset": binary_start, "byteLength": geometry_length, "width": 4,
            "roundTripByteIdentical": True, "decodedSha256": sha(optimized),
            "runtimeDecode": "Copy the packed numeric region before writing. N=byteLength/4; restored[4*i+c]=packed[c*N+i] for c=0..3 and i=0..N-1. Leave every byte outside the region untouched, then create the model/gltf-binary Blob.",
            "standardGlbPath": standard_asset["path"],
            "gzipBytesSaved": standard_asset["gzipBytes"] - asset["gzipBytes"],
        },
        "preserved": {
            "meshes": len(definition["meshes"]), "nodes": len(definition["nodes"]), "skins": len(definition["skins"]),
            "animationNames": [animation["name"] for animation in definition["animations"]],
            "allMeshNodesSkinAnimationAccessorDefinitionsUnchanged": True,
            "unchangedBinaryBufferViews": unchanged_views,
            "originalCharacterNormalMapUnchanged": True,
            "allOriginalNonImageBufferViewsByteIdentical": True,
        },
        "images": image_reports,
        "requiredExtension": "EXT_texture_webp (already supported by the vendored GLTFLoader)",
    }
    return asset, report


def optimize_sky() -> tuple[dict, dict]:
    source = ROOT / "assets" / "environment" / "sky.hdr"
    original = source.read_bytes()
    header = re.search(rb"-Y (\d+) \+X (\d+)\n", original)
    assert header, "Expected -Y +X Radiance orientation"
    height, width = map(int, header.groups())
    cursor = header.end()
    pixels = np.empty((height, width, 4), dtype=np.uint8)
    for y in range(height):
        assert original[cursor:cursor + 2] == b"\x02\x02"
        assert int.from_bytes(original[cursor + 2:cursor + 4], "big") == width
        cursor += 4
        for channel in range(4):
            x = 0
            while x < width:
                count = original[cursor]
                cursor += 1
                if count > 128:
                    count -= 128
                    assert count and x + count <= width
                    pixels[y, x:x + count, channel] = original[cursor]
                    cursor += 1
                else:
                    assert count and x + count <= width
                    pixels[y, x:x + count, channel] = np.frombuffer(original[cursor:cursor + count], dtype=np.uint8)
                    cursor += count
                x += count
    assert cursor == len(original)
    # Unsigned modulo-256 subtraction, reset independently on each row.
    delta = pixels.copy()
    delta[:, 1:, :] = pixels[:, 1:, :] - pixels[:, :-1, :]
    reconstructed = np.cumsum(delta.astype(np.uint32), axis=1).astype(np.uint8)
    assert np.array_equal(pixels, reconstructed), "HDR round trip is not lossless"
    asset = save_asset(
        "environment/sky.rgbe-xdelta", delta.tobytes(), "application/octet-stream",
        codec="rgbe-xdelta", width=width, height=height,
        byteOrder="row-major interleaved RGBE uint8; each channel differs from the previous pixel, reset at every row",
    )
    report = {
        "sourcePath": source.relative_to(ROOT).as_posix(),
        "sourceBytes": len(original), "sourceGzipBytes": len(gzip.compress(original, compresslevel=9, mtime=0)),
        "dimensions": [width, height], "optimizedRawBytes": asset["bytes"], "optimizedGzipBytes": asset["gzipBytes"],
        "lossless": True, "pixelRoundTripByteIdentical": True,
        "decodedRgbeSha256": sha(pixels.tobytes()),
        "runtimeDecode": "After decompressing the container, for every row and each i >= 4: row[i] = (row[i] + row[i-4]) & 255. Prefix #?RADIANCE\\nFORMAT=32-bit_rle_rgbe\\n\\n-Y HEIGHT +X WIDTH\\n and pass the flat RGBE buffer to HDRLoader. The byte count is WIDTH*HEIGHT*4, no RGBE precision or dimensions are reduced.",
        "compressionNote": "The raw x-delta file is larger than the source RLE HDR; it is intended to be included in the gzip-compressed application container. Do not distribute it as an uncompressed network replacement.",
    }
    return asset, report


def main() -> None:
    assert features.check("webp"), "Pillow must have WebP support"
    OUT.mkdir(parents=True, exist_ok=True)
    runtime = {"surfaces": {}, "characters": {}, "environment": {}}
    report = {
        "formatVersion": 1,
        "strategy": "1024 px photographic color + 512 px vector-filtered normal/roughness atlas; full character mesh/rig/animation and 1K character color/normal; lossless original-resolution RGBE sky",
        "rebuild": "python3 scripts/optimize-assets.py",
        "requirements": ["Python 3", "Pillow with WebP support", "NumPy"],
        "originalAssetsKept": True,
        "surfaces": [],
        "runtime": runtime,
    }
    for kind, source, meters in SURFACES:
        runtime["surfaces"][kind], entry = optimize_surface(kind, source, meters)
        report["surfaces"].append(entry)
        print(f"{kind}: {entry['sourceBytes']:,} -> {entry['optimizedBytes']:,} bytes", flush=True)
    runtime["characters"]["soldier"], report["character"] = optimize_character()
    runtime["environment"]["sky"], report["sky"] = optimize_sky()
    source_total = sum(entry["sourceBytes"] for entry in report["surfaces"]) + report["character"]["sourceBytes"] + report["sky"]["sourceBytes"]
    assets = []
    for surface in runtime["surfaces"].values():
        assets.extend([surface["map"], surface["aux"]])
    assets.extend([runtime["characters"]["soldier"], runtime["environment"]["sky"]])
    report["totals"] = {
        "sourceAssetBytes": source_total,
        "optimizedRawAssetBytes": sum(asset["bytes"] for asset in assets),
        "individualGzipBytes": sum(asset["gzipBytes"] for asset in assets),
        "individualGzipReductionPercent": round(100 * (1 - sum(asset["gzipBytes"] for asset in assets) / source_total), 2),
        "note": "Asset totals only; HTML, engine, application code, container metadata and base64 overhead are measured by the build step separately.",
    }
    REPORT.parent.mkdir(parents=True, exist_ok=True)
    REPORT.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n")
    print(json.dumps(report["totals"], ensure_ascii=False), flush=True)
    print(f"Manifest: {REPORT.relative_to(ROOT)}", flush=True)


if __name__ == "__main__":
    main()
