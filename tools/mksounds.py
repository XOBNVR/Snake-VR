import subprocess, json, base64, re, os, sys
SRC = sys.argv[1]; OUT = 'sounds'
R = SRC + '/rpg/x/RPG Sound Pack/'; Q = SRC + '/squish/'
pick = {
  'hit1': Q + 'squish_01_0.mp3', 'hit2': Q + 'squish_02.mp3', 'hit3': Q + 'squish_03.mp3',
  'gore1': Q + 'squishsplat_impact.mp3', 'gore2': Q + 'squish_06.mp3', 'gore3': R + 'NPC/slime/slime8.wav', 'gore4': R + 'NPC/slime/slime6.wav',
  'splat1': Q + 'squishpop.mp3', 'splat2': Q + 'squish_05.mp3', 'splat3': R + 'NPC/slime/slime3.wav',
  'swing1': R + 'battle/swing.wav', 'swing2': R + 'battle/swing2.wav', 'swing3': R + 'battle/swing3.wav',
  'step1': R + 'inventory/cloth.wav', 'step2': R + 'inventory/cloth-heavy.wav',
  'bones1': R + 'inventory/beads.wav', 'bones2': R + 'inventory/wood-small.wav',
  'bite1': R + 'NPC/beetle/bite-small.wav', 'bite2': R + 'NPC/beetle/bite-small2.wav', 'ui1': R + 'interface/interface1.wav',
}
cap = {'step1': 0.24, 'step2': 0.24}
out = {}; total = 0
for name, src in pick.items():
    pre = 'silenceremove=start_periods=1:start_threshold=-48dB'
    if name in cap: pre += ',atrim=0:%g,afade=t=out:st=%g:d=0.05' % (cap[name], cap[name] - 0.05)
    r = subprocess.run(['ffmpeg', '-hide_banner', '-nostdin', '-i', src, '-ac', '1', '-ar', '32000', '-af', pre + ',volumedetect', '-f', 'null', '-'], capture_output=True, text=True)
    m = re.search(r'max_volume: (-?[\d.]+) dB', r.stderr); gain = (-1.0 - float(m.group(1))) if m else 0.0
    dst = os.path.join(OUT, name + '.mp3')
    subprocess.run(['ffmpeg', '-hide_banner', '-nostdin', '-y', '-i', src, '-ac', '1', '-ar', '32000', '-af', pre + ',volume=%.2fdB' % gain, '-codec:a', 'libmp3lame', '-b:a', '56k', dst], capture_output=True, text=True, check=True)
    b = open(dst, 'rb').read(); out[name] = base64.b64encode(b).decode(); total += len(b)
    d = subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', dst], capture_output=True, text=True).stdout.strip()
    print('%s %.2fs %dB gain %+.1f;' % (name, float(d), len(b), gain), end=' ')
json.dump(out, open('sounds.json', 'w'))
print('\nTOTAL', total, 'bytes mp3,', len(json.dumps(out)), 'bytes json')
