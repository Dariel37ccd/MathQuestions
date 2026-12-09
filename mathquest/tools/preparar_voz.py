#!/usr/bin/env python3
"""
MathQuestions – preparar_voz.py
Convierte los audios recortados ("Sonido 01.ogg" … "Sonido 134.ogg") en los archivos que usa el juego
(assets/voz/<clave>.mp3), uniendo las frases largas y separando los números.

Uso (desde la carpeta del proyecto; necesita Python 3, numpy y ffmpeg):
    python tools/preparar_voz.py "ruta/a/sonidos del videojuego"

El orden de los 134 audios es el de tu grabación (ver MAPA abajo). Si grabas de nuevo en otro orden,
cambia MAPA / NUMEROS.
"""
import os, re, sys, subprocess, tempfile
import numpy as np

SR = 44100
SALIDA = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'assets', 'voz')

# clave -> audios (en orden) que forman esa clave
MAPA = {
    'bienvenida': [1], 'elige_rol': [2, 3, 4, 5],
    'rol_estudiante': [6, 7, 8], 'rol_profesor': [9, 10, 11, 12, 13], 'rol_invitado': [14, 15, 16],
    'bio_1': [17, 18, 19, 20], 'bio_2': [21, 22], 'bio_3': [23, 24, 25, 26], 'bio_4': [27, 28],
    'bio_5': [29, 30, 31], 'bio_6': [32, 33, 34], 'bio_7': [35, 36, 37, 38],
    'ok_1': [39], 'ok_2': [40], 'ok_3': [41], 'retry_1': [42, 43], 'retry_2': [44, 45],
    'fin_bien': [46, 47], 'fin_reintenta': [48, 49, 50], 'prueba_inicio': [51, 52, 53], 'prueba_fin': [54, 55, 56],
    'p_cuenta': [57], 'p_barras': [58], 'p_numeros': [59], 'p_suma': [60], 'p_resta': [61], 'p_mul': [62], 'p_div': [63],
    'p_cuanto_total': [66], 'p_cuanto_queda': [67], 'p_cuanto_toca': [68],
    'ex_suma_C': [69, 70, 71, 72], 'ex_suma_P': [73, 74, 75, 76], 'ex_suma_A': [77, 78, 79],
    'ex_resta_C': [80, 81, 82], 'ex_resta_P': [83, 84, 85], 'ex_resta_A': [86, 87],
    'ex_multiplicacion_C': [88, 89, 90], 'ex_multiplicacion_P': [91, 92, 93, 94], 'ex_multiplicacion_A': [95, 96],
    'ex_division_C': [97, 98, 99, 100], 'ex_division_P': [101, 102], 'ex_division_A': [103, 104],
}
# audios con varias palabras seguidas: (audio, [claves en orden])
PALABRAS = [(64, ['w_mas', 'w_menos']), (65, ['w_por', 'w_entre'])]
# audios 105..134: cuántos números contiene cada uno (van de 0 a 100 en orden)
NUMEROS = {105: 2, 106: 6, 107: 3, 108: 2, 109: 5, 110: 4, 111: 3, 112: 3, 113: 5, 114: 4, 115: 4, 116: 3, 117: 4, 118: 3,
           119: 2, 120: 3, 121: 3, 122: 2, 123: 3, 124: 3, 125: 4, 126: 3, 127: 3, 128: 4, 129: 4, 130: 3, 131: 3, 132: 4, 133: 3, 134: 3}
# segundos (dentro de cada audio) donde termina un número y empieza el siguiente
CORTES = {
    105: [0.66],
    106: [0.65, 0.97, 1.53, 2.34, 2.92],
    107: [0.42, 1.01],
    108: [0.39],
    109: [0.3, 1.18, 1.76, 2.63],
    110: [0.78, 1.49, 2.25],
    111: [0.75, 1.35],
    112: [0.81, 1.65],
    113: [0.74, 1.32, 2.14, 2.81],
    114: [0.65, 1.7, 2.66],
    115: [0.7, 1.7, 2.56],
    116: [0.8, 1.53],
    117: [0.89, 1.86, 2.68],
    118: [0.82, 1.67],
    119: [0.87],
    120: [0.82, 1.74],
    121: [0.95, 2.05],
    122: [0.8],
    123: [0.79, 1.61],
    124: [0.94, 1.82],
    125: [0.95, 1.9, 2.8],
    126: [0.75, 1.61],
    127: [0.94, 1.96],
    128: [0.95, 1.76, 2.84],
    129: [0.83, 1.57, 2.66],
    130: [0.79, 1.94],
    131: [0.87, 1.72],
    132: [0.75, 1.64, 2.42],
    133: [0.91, 1.76],
    134: [0.84, 1.81],
}
# letras de cada número (ayuda a ubicar los cortes: palabras más largas ocupan más tiempo)
UNI = 'cero uno dos tres cuatro cinco seis siete ocho nueve diez once doce trece catorce quince dieciséis diecisiete dieciocho diecinueve veinte'.split()
def palabra(n):
    if n <= 20: return UNI[n]
    if n < 30: return 'veinti' + UNI[n - 20]
    dec = {3: 'treinta', 4: 'cuarenta', 5: 'cincuenta', 6: 'sesenta', 7: 'setenta', 8: 'ochenta', 9: 'noventa'}
    if n == 100: return 'cien'
    return dec[n // 10] + ('' if n % 10 == 0 else ' y ' + UNI[n % 10])

def leer(ruta):
    raw = subprocess.check_output(['ffmpeg', '-loglevel', 'error', '-i', ruta, '-ac', '1', '-ar', str(SR), '-f', 'f32le', '-'])
    return np.frombuffer(raw, dtype=np.float32).copy()

def recortar(x, umbral=0.012, margen=0.03):
    """Quita el silencio del inicio y del final (deja un margen)."""
    a = np.abs(x); idx = np.where(a > umbral)[0]
    if not len(idx): return x
    i, j = max(0, idx[0] - int(margen * SR)), min(len(x), idx[-1] + int(margen * SR))
    return x[i:j]

def suave(x, ms=8):
    n = int(SR * ms / 1000); x = x.copy()
    if len(x) > 2 * n:
        x[:n] *= np.linspace(0, 1, n); x[-n:] *= np.linspace(1, 0, n)
    return x

def cortar_en(x, textos):
    """Corta x en len(textos) trozos: busca los puntos de menor energía cerca de donde tocaría según la longitud de cada palabra."""
    k = len(textos)
    if k == 1: return [x]
    x = recortar(x)
    hop = int(0.01 * SR)
    env = np.array([np.sqrt((x[i:i + hop] ** 2).mean()) for i in range(0, len(x) - hop, hop)])
    env = np.convolve(env, np.ones(3) / 3, mode='same')
    peso = np.array([len(t) + 3 for t in textos], float); acum = np.cumsum(peso) / peso.sum()
    cortes = []
    for j in range(k - 1):
        esperado = int(acum[j] * len(env)); ventana = max(6, int(len(env) / k * 0.35))
        lo, hi = max(1, esperado - ventana), min(len(env) - 1, esperado + ventana)
        if cortes: lo = max(lo, cortes[-1] + 12)
        cortes.append(lo + int(np.argmin(env[lo:hi])) if hi > lo else esperado)
    lim = [0] + [c * hop for c in cortes] + [len(x)]
    return [x[lim[i]:lim[i + 1]] for i in range(k)]

def guardar(clave, x):
    x = np.clip(x, -1, 1)
    with tempfile.NamedTemporaryFile(suffix='.raw') as t:
        t.write((x * 32767).astype('<i2').tobytes()); t.flush()
        subprocess.check_call(['ffmpeg', '-loglevel', 'error', '-y', '-f', 's16le', '-ar', str(SR), '-ac', '1', '-i', t.name,
                               '-codec:a', 'libmp3lame', '-b:a', '128k', os.path.join(SALIDA, clave + '.mp3')])

def main(carpeta):
    os.makedirs(SALIDA, exist_ok=True)
    def audio(n):
        for nombre in (f'Sonido {n:02d}.ogg', f'Sonido {n}.ogg'):
            if os.path.exists(os.path.join(carpeta, nombre)): return leer(os.path.join(carpeta, nombre))
        raise SystemExit(f'Falta el audio "Sonido {n:02d}.ogg" en {carpeta}')
    pausa = np.zeros(int(SR * 0.28), np.float32)          # pausa natural entre frases
    for clave, partes in MAPA.items():
        trozos = []
        for n in partes:
            trozos += [suave(recortar(audio(n))), pausa]
        guardar(clave, np.concatenate(trozos[:-1]))
    for n, claves in PALABRAS:
        for c, t in zip(claves, cortar_en(audio(n), [c[2:] for c in claves])): guardar(c, suave(recortar(t)))
    sig = 0
    for n in sorted(NUMEROS):
        nums = list(range(sig, sig + NUMEROS[n])); sig += NUMEROS[n]
        x = audio(n); lim = [0] + [int(t * SR) for t in CORTES.get(n, [])] + [len(x)]
        trozos = [x[lim[i]:lim[i + 1]] for i in range(len(lim) - 1)] if len(lim) - 1 == len(nums) else cortar_en(x, [palabra(v) for v in nums])
        for v, t in zip(nums, trozos): guardar(f'n_{v}', suave(recortar(t)))
    print(f'Listo: {len(os.listdir(SALIDA))} archivos en {os.path.abspath(SALIDA)}')

if __name__ == '__main__':
    if len(sys.argv) < 2: raise SystemExit(__doc__)
    main(sys.argv[1])
