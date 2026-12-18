"""Copy full-size PNG inputs for the two selected H3 cuts, without resampling.

The two illustration stills have no upstream project; their PNGs in public/demos are the
sources, so they are kept as they are and only re-listed.
"""
import argparse
import hashlib
import json
from pathlib import Path
import shutil
from tempfile import TemporaryDirectory

from PIL import Image


def read_json(path):
    return json.loads(path.read_text())


def prepare(out, *, id_, title, detail, screen, suggested, source_root, source, cut):
    frames = []
    size = source["size"]
    if cut.get("effective_source_size", cut["size"]) != size:
        raise ValueError(f"{id_}: selected cut does not match the input canvas")

    directory = out / id_
    directory.mkdir()
    for i, (raw, chosen) in enumerate(zip(source["frames"], cut["frames"], strict=True), 1):
        original = chosen.get("source", chosen)
        sha = raw["sha256"]
        src = source_root / raw["path"]
        if original["source_sha256"] != sha or hashlib.sha256(src.read_bytes()).hexdigest() != sha:
            raise ValueError(f"{id_}: source frame {i} does not match the selected cut")
        with Image.open(src) as im:
            if im.format != "PNG" or list(im.size) != size:
                raise ValueError(f"{id_}: unexpected frame format or dimensions at frame {i}")
            if i == 1:
                thumb = im.convert("RGB")
                thumb.thumbnail((168, 96), Image.Resampling.BOX)
                thumb.save(directory / "poster.webp", "WEBP", lossless=True)
        path = directory / f"{i:03d}.png"
        shutil.copyfile(src, path)
        frames.append(dict(path=path.relative_to(out).as_posix(), hash=sha,
                           sourceFrame=original["source_index"] + 1, durationMs=chosen["duration_ms"]))

    return dict(id=id_, title=title, detail=detail, screen=screen, suggested=suggested,
                width=size[0], height=size[1], loop=cut["loop"],
                poster=f"{id_}/poster.webp", frames=frames, group="pixel")


STILLS = [
    dict(id="illustration-veil-girl", title="白纱少女 · 纱与烟", screen="#02c133",
         detail="插画特效：白纱、烟雾和水花在绿幕上，用来对比半透明抠图保留的纱和烟。自制样图，1 帧。"),
    dict(id="illustration-teapot-splash", title="茶壶 · 水花", screen="#02ba2f",
         detail="插画特效：飞溅的水花和实心的金色茶壶，用来对比水花保留半透明、金色部分保持实心。自制样图，1 帧。"),
]


def still(out, staged, row):
    """A single-frame example kept from public/demos; 自动 shows it with semi-transparency."""
    src = out / row["id"] / "001.png"
    directory = staged / row["id"]
    directory.mkdir()
    shutil.copyfile(src, directory / "001.png")
    with Image.open(src) as im:
        if im.format != "PNG":
            raise ValueError(f"{row['id']}: expected a PNG")
        size = im.size
        thumb = im.convert("RGB")
        thumb.thumbnail((168, 96), Image.Resampling.BOX)
        thumb.save(directory / "poster.webp", "WEBP", lossless=True)
    sha = hashlib.sha256(src.read_bytes()).hexdigest()
    return dict(row, suggested="auto", group="illustration", width=size[0], height=size[1], loop=False,
                poster=f"{row['id']}/poster.webp",
                frames=[dict(path=f"{row['id']}/001.png", hash=sha, sourceFrame=1, durationMs=1000)])


def main():
    root = Path(__file__).resolve().parents[1]
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--studio-output", type=Path, default=root.parent / "h3-character-studio/output")
    studio = parser.parse_args().studio_output
    attack = studio / "dungeon-gate-knight-pixel64-b-h3-slash-40steps"
    attack_matte = attack / "workbench-key-8e05753f47ef"
    walk = studio / "dungeon-gate-knight-01-S-walk.QIcJB2/take-05-pixel64-b"
    loop = read_json(walk / "review/loop-selection.json")
    walk_source = read_json(walk / "project/assets" / loop["selected_source"] / "source.json")
    if [row["sha256"] for row in walk_source["frames"]] != loop["frame_sha256"]:
        raise ValueError("Walking input no longer matches the selected loop")

    out = root / "public/demos"
    out.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(prefix=".demos-", dir=out.parent) as tmp:
        staged = Path(tmp)
        demos = [
            prepare(staged, id_="gate-knight-b-slash-native", title="B 版骑士 · 右挥斩",
                    detail="最终挥斩版本对应的洋红底原尺寸序列。保留完整 56 帧，不做像素化。",
                    screen=read_json(attack_matte / "effective-recipe.json")["shared"]["color"], suggested="magenta-protect",
                    source_root=attack, source=read_json(attack / "run/raw-source/source.json"),
                    cut=read_json(attack_matte / "native/animation.json")),
            prepare(staged, id_="gate-knight-b-walk-native", title="B 版骑士 · 正面行走",
                    detail="最终行走循环对应的绿底原尺寸选段。保留 26 帧及首尾时序，不做像素化。",
                    screen="#01f700", suggested="chroma", source_root=walk / "project",
                    source=walk_source, cut=read_json(walk / "review/nearest-ab/native-64/animation.json")),
        ]
        demos += [still(out, staged, row) for row in STILLS]
        for demo in demos:
            dest = out / demo["id"]
            if dest.is_dir():
                shutil.rmtree(dest)
            (staged / demo["id"]).rename(dest)
        catalog = staged / "catalog.json"
        catalog.write_text(json.dumps({"demos": demos}, ensure_ascii=False, indent=2) + "\n")
        catalog.replace(out / catalog.name)

    for obsolete in ("b64-raw-small-cut", "b64-right-slash", "v5-background-green"):
        directory = out / obsolete
        if directory.is_dir():
            shutil.rmtree(directory)

    size = sum((out / frame["path"]).stat().st_size for demo in demos for frame in demo["frames"])
    print(len(demos), "examples,", sum(len(demo["frames"]) for demo in demos), "frames,", f"{size / 1024 ** 2:.2f} MiB")


if __name__ == "__main__":
    main()
