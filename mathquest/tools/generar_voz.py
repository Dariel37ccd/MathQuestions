#!/usr/bin/env python3
"""
Genera las grabaciones de Don Bosco (assets/voz/<clave>.mp3) a partir de js/guion.js.

Usa voces neuronales de Microsoft (paquete `edge-tts`). Suenan mucho más
naturales que las voces del navegador, pero NO son una persona real:
si quieres la mejor calidad, graba las mismas frases con una voz humana
y guarda cada una con el nombre de su clave.

Uso:
    pip install edge-tts
    python tools/generar_voz.py                      # genera lo que falte
    python tools/generar_voz.py --voz es-MX-JorgeNeural
    python tools/generar_voz.py --lista              # solo muestra las voces en español
    python tools/generar_voz.py --solo bienvenida bio_1
    python tools/generar_voz.py --forzar             # regenera todo
"""
import argparse, asyncio, json, pathlib, sys

RAIZ = pathlib.Path(__file__).resolve().parent.parent
GUION = RAIZ / 'js' / 'guion.js'
SALIDA = RAIZ / 'assets' / 'voz'
VOZ_POR_DEFECTO = 'es-EC-LuisNeural'   # voz masculina de Ecuador; alternativa: es-MX-JorgeNeural, es-CO-GonzaloNeural

def leer_guion():
    texto = GUION.read_text(encoding='utf-8')
    return json.loads(texto[texto.index('{'): texto.rindex('}') + 1])

async def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--voz', default=VOZ_POR_DEFECTO)
    ap.add_argument('--velocidad', default='-12%', help='más lento = más calmado (ej. -12%%)')
    ap.add_argument('--tono', default='-2Hz')
    ap.add_argument('--solo', nargs='*', help='claves concretas a generar')
    ap.add_argument('--forzar', action='store_true')
    ap.add_argument('--lista', action='store_true')
    ap.add_argument('--simulacro', action='store_true', help='no genera nada, solo cuenta')
    a = ap.parse_args()

    guion = leer_guion()
    if a.lista:
        import edge_tts
        for v in await edge_tts.list_voices():
            if v['Locale'].startswith('es-'): print(v['ShortName'], v['Gender'])
        return
    claves = a.solo or list(guion)
    faltan = [k for k in claves if k not in guion]
    if faltan: sys.exit('Claves que no existen en el guion: ' + ', '.join(faltan))
    SALIDA.mkdir(parents=True, exist_ok=True)
    pendientes = [k for k in claves if a.forzar or not (SALIDA / f'{k}.mp3').exists()]
    print(f'{len(claves)} frases en el guion, {len(pendientes)} por generar con {a.voz}')
    if a.simulacro: return

    import edge_tts
    for i, k in enumerate(pendientes, 1):
        destino = SALIDA / f'{k}.mp3'
        for intento in range(3):
            try:
                await edge_tts.Communicate(guion[k], a.voz, rate=a.velocidad, pitch=a.tono).save(str(destino))
                break
            except Exception as e:
                if intento == 2: print(f'  ✗ {k}: {e}'); destino.unlink(missing_ok=True)
                else: await asyncio.sleep(1.5)
        else:
            continue
        if destino.exists(): print(f'  [{i}/{len(pendientes)}] {k}.mp3')
    print('Listo. Escucha varios archivos antes de publicar.')

asyncio.run(main())
