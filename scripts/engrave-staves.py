#!/usr/bin/env -S uv run --script
# /// script
# requires-python = ">=3.10"
# dependencies = ["verovio==6.4.1"]
# ///
"""Render ChoirBench's rehearsal excerpts offline from Joshua Koo's Mutopia edition."""
import json
import re
import argparse
from dataclasses import dataclass, replace
from pathlib import Path
from xml.etree import ElementTree as ET

import verovio

SCRIPTS = Path(__file__).resolve().parent
SCORE = SCRIPTS.parent / "public/score"
SVG = "http://www.w3.org/2000/svg"
ET.register_namespace("", SVG)
ET.register_namespace("xlink", "http://www.w3.org/1999/xlink")
DURATION = {4 / d * dots: (d, dots != 1) for d in (1, 2, 4, 8, 16) for dots in (1, 1.5)}
PITCH_NAMES = "cdefgab"
NATURAL_PITCH = dict(zip(PITCH_NAMES, [0, 2, 4, 5, 7, 9, 11]))


@dataclass
class Event:
    beat: float
    duration: float
    name: str
    midi: int | None
    sharp: bool
    marks: str
    attack: float
    syl: dict | None = None


def parse_engraving(source, notes, part):
    """Independently recover the written voice and syllable positions from LilyPond."""
    tokens = source.split(r"\time 4/4", 1)[1].split(r"\bar", 1)[0]
    tokens = re.sub(r"%[^\n]*", "", tokens).replace(r"-\fermata", "!")
    tokens = tokens.replace(r"\clef bass", "").replace("|", " | ")
    tokens = re.sub(r"\s+~", "~", tokens)
    tokens = re.sub(r"\s*\*\s*", "*", tokens)
    tokens = re.sub(r"\br\s+(\d+)", r"r\1", tokens)
    anchor = re.search(r"\\relative c([',]*)", source)[1]
    beat, degree, octave, duration = 0, 0, 3 + anchor.count("'") - anchor.count(","), 1
    events = []
    for token in tokens.split():
        if token == "|":
            assert beat % 4 == 0, f"Bad bar at {beat}"
            continue
        match = re.fullmatch(r"([a-grR])(is)?([',]*)(\d+)?(\.?)(?:\*(\d+))?([\[\]()~!]*)", token)
        if not match:
            raise ValueError(f"Unsupported LilyPond token: {token}")
        name, sharp, shifts, denominator, dot, repeats, marks = match.groups()
        if denominator:
            duration = 4 / int(denominator) * (1.5 if dot else 1)
        midi = None
        if name in PITCH_NAMES:
            next_degree = PITCH_NAMES.index(name)
            octave += int(degree - next_degree > 3) - int(next_degree - degree > 3)
            octave += shifts.count("'") - shifts.count(",")
            degree = next_degree
            midi = 12 * (octave + 1) + NATURAL_PITCH[name] + bool(sharp)
        for _ in range(int(repeats or 1)):
            attack = events[-1].attack if events and "~" in events[-1].marks else beat
            events.append(Event(beat, duration, name, midi, bool(sharp), marks, attack))
            beat += duration

    words = re.search(r"\w+Lyrics\s*=\s*\\lyricmode\s*\{([^}]+)", source)[1]
    if part == "alto":
        words, count = re.subn(r"Herr der Herrn,\s+der Wel -- ten Gott,",
                               "King of Kings, and Lord of Lords.", words)
        assert count == 4
    words = re.sub(r"%[^\n]*", "", words).split()
    underlay = []
    for i, word in enumerate(words):
        if word in {"--", "__"}:
            continue
        left = i > 0 and words[i - 1] == "--"
        right = i + 1 < len(words) and words[i + 1] == "--"
        extends = i + 1 < len(words) and words[i + 1] == "__"
        attrs = {}
        if left or right:
            attrs["wordpos"] = "m" if left and right else ("i" if right else "t")
        if right or extends:
            attrs["con"] = "d" if right else "u"
        underlay.append({"word": word, "attrs": attrs})

    sounding = [e for e in events if e.midi is not None]
    new_notes = [e for e in sounding if e.attack == e.beat]
    durations = {}
    for e in sounding:
        durations[e.attack] = durations.get(e.attack, 0) + e.duration
    index = 0
    in_beam = in_slur = False
    for e, note in zip(new_notes, notes, strict=True):
        assert (e.midi, e.beat, durations[e.beat]) == (note["midi"], note["beat"], note["duration"])
        if not (in_slur or in_beam):
            e.syl = underlay[index]
            index += 1
        assert (e.syl["word"] if e.syl else "—") == note["lyric"], (part, e.beat, e.syl, note)
        in_beam = (in_beam or "[" in e.marks) and "]" not in e.marks
        in_slur = (in_slur or "(" in e.marks) and ")" not in e.marks
    assert [w["word"] for w in underlay[index:]] in ([], ["Hal", "le", "lu", "jah!"])
    assert beat == 376 and "!" in new_notes[-1].marks
    return events


def fragment(events, start, end):
    """Clip silence at practice boundaries. Ties and vowels stay whole."""
    result = []
    for e in events:
        left, right = max(start, e.beat), min(end, e.beat + e.duration)
        if left >= right:
            continue
        if left == e.beat and right == e.beat + e.duration:
            result.append(e)
        else:
            assert e.midi is None and right - left in DURATION
            result.append(replace(e, beat=left, duration=right - left))
    return result


def element(parent, tag, **attributes):
    return ET.SubElement(parent, tag, {k: str(v) for k, v in attributes.items()})


def excerpt_levels(events, marks, courtesy):
    first = next(e.beat for e in events if e.midi is not None)
    last = events[-1].beat
    levels = {m["beat"]: m for m in marks if first <= m["beat"] <= last}
    if courtesy and first not in levels:
        prior = next((m for m in reversed(marks) if m["beat"] < first), None)
        if prior:
            levels[first] = {**prior, "printed": f"[{prior['mark']}]", "courtesy": True}
    return levels


def make_mei(events, levels, index, part):
    doc = ET.Element("mei", xmlns="http://www.music-encoding.org/ns/mei", meiversion="5.0")
    element(doc, "meiHead")
    score = element(element(element(element(doc, "music"), "body"), "mdiv"), "score")
    spec = element(score, "scoreDef", **{"meter.count": 4, "meter.unit": 4, "key.sig": "2s"})
    clef = {"clef.shape": "F", "clef.line": 4} if part == "bass" else {"clef.shape": "G", "clef.line": 2}
    if part == "tenor":
        clef.update({"clef.dis": 8, "clef.dis.place": "below"})
    element(element(spec, "staffGrp"), "staffDef", n=1, lines=5, **clef)
    section = element(score, "section")
    bars, ends, pointers = {}, {}, {}
    tie_start = slur_start = beam = None
    for e in events:
        bar = int(e.beat // 4 + 1)
        if bar not in bars:
            measure_id = f"p{index}-bar{bar}"
            measure = element(section, "measure", n=bar, **{"xml:id": measure_id, "metcon": "false"})
            layer = element(element(measure, "staff", n=1), "layer", n=1)
            accidentals = {}
            bars[bar] = measure
        ends[bar] = e.beat + e.duration
        new_id = f"p{index}-t{int(e.beat * 4)}"
        pointers[new_id] = e
        denom, dotted = DURATION[e.duration]
        attrs = {"xml:id": new_id, "dur": denom}
        if dotted:
            attrs["dots"] = 1
        if e.midi is None:
            element(layer, "rest", **attrs)
            continue
        if "[" in e.marks:
            assert beam is None
            beam = element(layer, "beam")
        attrs.update(pname=e.name, oct=e.midi // 12 - 1)
        pitch = (e.name, attrs["oct"])
        if accidentals.get(pitch, e.name in "fc") != e.sharp:
            attrs["accid"] = "s" if e.sharp else "n"
        elif e.sharp:
            attrs["accid.ges"] = "s"
        accidentals[pitch] = e.sharp
        note = element(beam if beam is not None else layer, "note", **attrs)
        if e.beat in levels:
            mark = levels[e.beat]
            dyn = element(measure, "dynam", startid="#" + new_id, place="above",
                          **{"xml:id": f"p{index}-level{int(e.beat * 4)}"})
            dyn.text = mark.get("printed", mark["mark"])
        if e.syl:
            syllable = element(element(note, "verse", n=1), "syl", **e.syl["attrs"])
            syllable.text = e.syl["word"]
        if tie_start:
            first_measure, first_id = tie_start
            element(first_measure, "tie", startid="#" + first_id, endid="#" + new_id)
            tie_start = None
        if "~" in e.marks:
            tie_start = (measure, new_id)
        if "(" in e.marks:
            assert slur_start is None
            slur_start = (measure, new_id)
        if ")" in e.marks:
            first_measure, first_id = slur_start
            element(first_measure, "slur", startid="#" + first_id, endid="#" + new_id)
            slur_start = None
        if "]" in e.marks:
            assert beam is not None
            beam = None
        if "!" in e.marks:
            element(measure, "fermata", startid="#" + new_id, place="above")
    assert tie_start is slur_start is beam is None, "Boundary cuts an engraving group"
    for bar, measure in bars.items():
        if ends[bar] != bar * 4:
            measure.set("right", "invis")
        elif ends[bar] == 376:
            measure.set("right", "end")
    return ET.tostring(doc, encoding="unicode"), pointers


def annotate(svg, events, levels, phrase, index, part):
    root = ET.fromstring(svg)
    _x, _y, width, height = root.get("viewBox").split()
    root.set("width", width)
    root.set("height", height)
    root.set("role", "img")
    root.set("aria-labelledby", f"p{index}-title p{index}-desc")
    for pos, (tag, content) in enumerate((
        ("title", f"{part.title()} · {phrase['title']}"),
        ("desc", f"{phrase['text']} Handel, Messiah, Hallelujah. "
                 f"{dict(tenor='Octave treble', bass='Bass').get(part, 'Treble')} clef. "
                 "D major, four quarter beats per measure. "
                 f"Public-domain Mutopia edition by Joshua Koo. {part.title()} dynamics from Prout, Novello, 1902."),
    )):
        item = ET.Element(f"{{{SVG}}}{tag}", id=f"p{index}-{tag}")
        item.text = content
        root.insert(pos, item)
    for group in root.iter():
        classes = (group.get("class") or "").split()
        ident = group.get("id", "")
        if "definition-scale" in classes:
            group.set("color", "inherit")
            group.set("fill", "currentColor")
        elif "notehead" in classes:
            group.set("fill", "currentColor")
        elif "measure" in classes:
            group.set("data-bar", ident.split("-bar")[1])
        elif "dynam" in classes:
            at = int(ident.split("-level")[1]) / 4
            marking = levels[at]
            group.set("data-mark-beat", f"{at:g}")
            group.set("data-dynamic", marking["mark"])
            group.set("data-source-beat", str(marking["beat"]))
            carried = marking.get("courtesy", False)
            group.set("data-courtesy", str(carried).lower())
            name = {"f": "forte", "p": "piano", "ff": "fortissimo"}[marking["mark"]]
            group.set("aria-label", f"{name}, {'continuing' if carried else 'printed dynamic'}")
        if ident not in events:
            continue
        e = events[ident]
        group.set("data-written-beat", f"{e.beat:g}")
        group.set("data-written-duration", f"{e.duration:g}")
        group.set("aria-label", "Rest")
        if e.midi is not None:
            group.set("data-beat", f"{e.attack:g}")
            group.set("data-midi", str(e.midi))
            pitch = f"{e.name.upper()}{' sharp' if e.sharp else ''} {e.midi // 12 - 1}"
            label = e.syl["word"] if e.syl else ("tied continuation" if e.beat != e.attack else "continue vowel")
            group.set("aria-label", f"{pitch}, {label}")
    return ET.tostring(root, encoding="unicode") + "\n"


def engrave(part, printable):
    score = json.loads((SCORE / f"hallelujah-{part}.json").read_text())
    source = "engrave-source.ly" if part == "tenor" else part + ".ly"
    events = parse_engraving((SCRIPTS / source).read_text(), score["notes"], part)
    engraver = verovio.toolkit()
    engraver.setOptions({
        "breaks": "none", "adjustPageHeight": True, "adjustPageWidth": True,
        "pageMarginTop": 12, "pageMarginBottom": 12, "pageMarginLeft": 20, "pageMarginRight": 20,
        "header": "none", "footer": "none", "scale": 50, "svgViewBox": True,
        "xmlIdChecksum": True, "smuflTextFont": "none",
    })
    marks = json.loads((SCORE / f"{part}-dynamics.json").read_text())["marks"]
    assert all(any(n["beat"] == m["beat"] for n in score["notes"]) for m in marks)
    if printable:
        # Standard automatic system breaks for a continuous, printable part.
        engraver.setOptions({
            "breaks": "auto", "adjustPageHeight": False, "adjustPageWidth": False,
            "pageWidth": 1800, "pageHeight": 2150, "scale": 100,
            "pageMarginLeft": 16, "pageMarginRight": 16,
            "spacingSystem": 8, "mnumInterval": 0, "justifyVertically": False,
        })
        mei, _ = make_mei(events, {m["beat"]: m for m in marks}, "print", part)
        if not engraver.loadData(mei):
            raise ValueError(f"Could not engrave printable {part} part")
        print(json.dumps([engraver.renderToSVG(i + 1) for i in range(engraver.getPageCount())]))
        return
    phrases = score["phrases"]
    for folder in ("staves", "systems"):
        target = (SCORE if part == "tenor" else SCORE / part) / folder
        target.mkdir(exist_ok=True, parents=True)
        for i, phrase in enumerate(phrases):
            start, end = phrase["startBeat"], phrase["endBeat"]
            if folder == "systems":
                start = start if i else 0
                end = phrases[i + 1]["startBeat"] if i + 1 < len(phrases) else score["totalBeats"]
            excerpt = fragment(events, start, end)
            levels = excerpt_levels(excerpt, marks, courtesy=folder == "staves")
            mei, pointers = make_mei(excerpt, levels, i + 1, part)
            if not engraver.loadData(mei) or engraver.getPageCount() != 1:
                raise ValueError(f"Could not render {phrase['title']}")
            raw = engraver.renderToSVG(1)
            svg = annotate(raw, pointers, levels, phrase, i + 1, part)
            (target / f"{i + 1:02}.svg").write_text(svg)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--part", choices=["soprano", "alto", "tenor", "bass"])
    parser.add_argument("--print-pages", action="store_true")
    args = parser.parse_args()
    for part in ([args.part or "tenor"] if args.part or args.print_pages else ["soprano", "alto", "tenor", "bass"]):
        engrave(part, args.print_pages)
