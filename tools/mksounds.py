import subprocess, json, base64, re, os, sys
SRC = sys.argv[1]; OUT = 'sounds'
R = SRC + '/rpg/x/RPG Sound Pack/'      # SRC holds the downloaded packs, unzipped: the RPG Sound Pack, 25 CC0 mud sfx, 40 CC0 water / splash / slime SFX
def find(name):
    for root, _, files in os.walk(SRC):
        if name in files and '__MACOSX' not in root: return os.path.join(root, name)
    sys.exit('missing ' + name)
# Flesh: wet mud squelches and real slime (CC0, OpenGameArt: "25 CC0 mud sfx", "40 CC0 water / splash / slime SFX").
pick = {
  'hit1': find('mud_01.ogg'), 'hit2': find('mud_05.ogg'), 'hit3': find('mud_09.ogg'), 'hit4': find('mud_12.ogg'), 'hit5': find('mud_14.ogg'),
  'gore1': find('mud_04.ogg'), 'gore2': find('mud_19.ogg'), 'gore3': find('mud_17.ogg'), 'gore4': find('mud_03.ogg'), 'gore5': find('slime_09.ogg'),
  'splat1': find('mud_06.ogg'), 'splat2': find('mud_10.ogg'), 'splat3': find('mud_11.ogg'), 'splat4': find('mud_24.ogg'), 'splat5': find('slime_12.ogg'),
  'slush1': find('slime_03.ogg'), 'slush2': find('slime_13.ogg'), 'slush3': find('slime_08.ogg'), 'slush4': find('slime_10.ogg'), 'slush5': find('mud_20.ogg'),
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
