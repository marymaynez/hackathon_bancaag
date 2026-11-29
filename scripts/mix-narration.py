"""Mezcla la narración (un .wav por escena) con el video grabado, según marks.json.
Uso: python3 scripts/mix-narration.py <video.webm> <marks.json> <carpeta_wavs> <salida.mp4>
Los .wav se generan con Piper TTS a partir de scripts/narration.json (ver README)."""
import json, subprocess, sys

video, marks_path, wav_dir, out = sys.argv[1:5]
marks = json.load(open(marks_path))
args = ['ffmpeg', '-y', '-loglevel', 'error', '-i', video]
filt = []
for i, m in enumerate(marks, 1):
    args += ['-i', f"{wav_dir}/{m['id']}.wav"]
    filt.append(f"[{i}:a]aresample=48000,adelay={m['ms']}|{m['ms']}[a{i}]")
filt.append(''.join(f'[a{i}]' for i in range(1, len(marks) + 1)) + f'amix=inputs={len(marks)}:normalize=0,loudnorm=I=-16:TP=-1.5[aout]')
args += ['-filter_complex', ';'.join(filt), '-map', '0:v', '-map', '[aout]', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '20',
         '-preset', 'medium', '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', '-shortest', out]
subprocess.run(args, check=True)
print('Listo:', out)
