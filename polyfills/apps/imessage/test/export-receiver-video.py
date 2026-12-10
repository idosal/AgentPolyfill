"""Export one received reply and its interaction from a successful Budget receiver test."""
import argparse
import json
import shutil
from pathlib import Path
import subprocess
import tempfile

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("run", type=Path, help="private agent-simulator.py evidence directory")
parser.add_argument("output", type=Path)
parser.add_argument("--unpaired", action="store_true", help="export the received tap and pairing requirement")
parser.add_argument("--direct-native", action="store_true", help="export a native direct reply and Budget interaction")
parser.add_argument("--connect-in-chat", action="store_true", help="select the first-use native connection test (private footage)")
parser.add_argument("--index", type=int, default=0, help="zero-based reply in this run")
args = parser.parse_args()
result = args.run / "receiver.xcresult"
test_id = ("MessagesHostTests/testDirectNativeReply()" if args.direct_native else
           "MessagesHostTests/testConnectReceivedReply()" if args.connect_in_chat
           else "MessagesHostTests/testReceivedAgentReply()")


def xcresult(command):
    return json.loads(subprocess.check_output([
        "xcrun", "xcresulttool", "get", "test-results", command, "--path", str(result), "--test-id", test_id]))


if args.output.exists():
    parser.error("Choose a new output filename.")
if xcresult("test-details").get("testResult") != "Passed":
    parser.error("The receiver test must pass before its movie can be exported.")

with tempfile.TemporaryDirectory(dir=args.run) as folder:
    interval = Path(folder) / "interval.mkv"
    ffmpeg = ["ffmpeg", "-hide_banner", "-loglevel", "error", "-n", "-threads", "1", "-filter_threads", "1"]
    subprocess.run(["xcrun","xcresulttool","export","attachments","--path",str(result),
                    "--output-path",folder,"--test-id",test_id],check=True,stdout=subprocess.DEVNULL)
    attachments = [item for run in json.loads((Path(folder)/"manifest.json").read_text()) for item in run["attachments"]]
    def shots(title):
        return [Path(folder)/item["exportedFileName"] for item in attachments
                if item["suggestedHumanReadableName"].startswith(title + "_")
                and item["exportedFileName"].endswith(".png")]
    before, = shots(f"Before tapping received reply {args.index}")
    outcome = "Pairing required after received tap" if args.unpaired else "Original app from received reply"
    after, = shots(f"{outcome} {args.index}")
    ending = shots(f"Updated transcript {args.index}") or shots(f"Updated received reply {args.index}")

    # Simulator video time can drift from XCTest wall time. Find both verified
    # screenshots in the actual footage, ignoring the clock and home indicator.
    fps = 3
    width, height = 64, 124
    def decoded(path, is_movie=False):
        filters = f"scale={width}:144,crop={width}:{height}:0:14,format=gray"
        if is_movie:
            filters = f"fps={fps}," + filters
        return subprocess.check_output([*ffmpeg,"-i",str(path),"-vf",filters,"-an","-f","rawvideo","-"])
    movie = decoded(args.run/"screen.mp4", True)
    size = width * height
    anchors = [decoded(before), decoded(after)]
    assert all(len(shot) == size for shot in anchors) and len(movie) % size == 0
    distances = [[], []]
    for offset in range(0,len(movie),size):
        frame = movie[offset:offset+size]
        for scores, target in zip(distances, anchors):
            scores.append(sum(abs(a-b) for a,b in zip(frame,target)) / size)
    opening, edited = distances
    if not edited or min(edited) > 5:
        parser.error("The post-tap screenshot could not be matched to the recording.")
    best_edit = min(edited)
    end = next(i for i,difference in enumerate(edited) if difference <= best_edit + 0.25)
    if args.direct_native:
        # Both agents can produce the same edited chart. Identify the received caption
        # immediately preceding each matching edit, using the actual attachment times.
        timestamps={row["exportedFileName"]:row["timestamp"] for row in attachments}
        span=int(fps*(timestamps[after.name]-timestamps[before.name]+8))
        matches=[i for i,score in enumerate(edited) if score<=best_edit+0.25 and
                 (i==0 or edited[i-1]>best_edit+0.25)]
        pairs=[(min(opening[max(0,i-span):i]),i) for i in matches if i>0]
        if not pairs: parser.error("The received reply and its edit could not be matched together.")
        end=min(pairs)[1]
    prior = opening[:end]
    if not prior or min(prior) > 5:
        parser.error("The incoming reply screenshot could not be matched before the app opened.")
    threshold = min(prior) + 0.65
    last = max(i for i,difference in enumerate(prior) if difference <= threshold)
    first = last
    while first > 0 and last-first < 5 and opening[first-1] <= threshold:
        first -= 1
    start = max(0,first/fps - 0.6)
    duration = end/fps - start + 1.1
    # Decode before seeking. Simulator H.264 can have sparse presentation timestamps
    # and out-of-order packets that make a demuxer seek land on a different screen.
    subprocess.run([*ffmpeg, "-i", str(args.run / "screen.mp4"), "-ss", str(start), "-t", str(duration),
                    "-vf", "fps=30,scale=720:-2:flags=lanczos", "-c:v", "ffv1", "-an", str(interval)], check=True)
    # Hold the actual receiver and edited-app screenshots so brief UI transitions
    # remain readable. The interval between them plays at its recorded speed.
    height = int(subprocess.check_output(["ffprobe","-v","error","-select_streams","v:0",
                 "-show_entries","stream=height","-of","csv=p=0",str(interval)],text=True).strip())
    inputs = ["-i",str(interval)]
    stills = [(before,1.7),(after,1.2)]
    if ending:
        shot, = ending
        stills.append((shot,2.2))
    filters = ["[0:v]setsar=1,format=yuv420p[live]"]
    for index,(shot,hold) in enumerate(stills,1):
        inputs += ["-loop","1","-framerate","30","-t",str(hold),"-i",str(shot)]
        filters.append(f"[{index}:v]scale=720:{height}:force_original_aspect_ratio=decrease:flags=lanczos,"
                       f"pad=720:{height}:(ow-iw)/2:(oh-ih)/2,setsar=1,format=yuv420p[s{index}]")
    order = "[s1][live][s2]" + ("[s3]" if ending else "")
    filters.append(f"{order}concat=n={len(stills)+1}:v=1:a=0[clip]")
    video = ["-filter_complex_threads","1","-filter_complex",";".join(filters),"-map","[clip]"]
    subprocess.run([*ffmpeg,*inputs,*video,"-c:v","libx264","-pix_fmt","yuv420p","-crf","18",
                    "-preset","veryfast","-an","-map_metadata","-1","-movflags","+faststart",str(Path(folder)/"clip.mp4")],check=True)
    # Preserve an existing deliverable if another exporter completed concurrently.
    with (Path(folder)/"clip.mp4").open("rb") as clip, args.output.open("xb") as dest:
        shutil.copyfileobj(clip, dest)
