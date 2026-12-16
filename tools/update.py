#!/usr/bin/env python3
"""
Обновление квартир Группы Аквилон (Москва) из партнёрских фидов (формат ЦИАН, ai.allio.agency).
Фидов несколько — по одному на ЖК; скрипт склеивает их в один flats.json.

В фидах только квартиры в продаже. Если квартира пропала из фида, значит у застройщика её
забронировали или продали. Она остаётся на сайте с пометкой «Бронь» (поле bk — время, когда пропала)
ещё HOLD_DAYS дней. Если вернулась в фид — бронь снимается, если нет — квартира удаляется.

Если какой-то фид не скачался, пустой или в нём подозрительно мало квартир, квартиры этого ЖК
берутся из прежнего flats.json без изменений (брони по нему не ставятся).

Запуск: python3 tools/update.py [папка_с_локальными_фидами f1.xml f2.xml …]
"""
import collections
import concurrent.futures
import datetime as dt
import hashlib
import io
import json
import os
import re
import sys
import time
import urllib.request
import xml.etree.ElementTree as ET

try:
    from PIL import Image
    Image.MAX_IMAGE_PIXELS = None       # рендеры в фиде бывают до 160 Мп — это не «бомба»
except ImportError:
    Image = None

FEEDS = [
    'https://ai.allio.agency/feeds/cian_mos_studiya1_komnatnayaevro_2_k2_komnatnayaevro_3_kevro_4_k_1.xml',
    'https://ai.allio.agency/feeds/cian_mos_studiya1_komnatnayaevro_2_k2_komnatnayaevro_3_kdeluxejunior_suitestandardstudiosuperior_1.xml',
    'https://ai.allio.agency/feeds/cian_mos_studiya1_komnatnayaevro_2_k2_komnatnayaevro_3_kevro_4_kevro_5_k_2.xml',
    'https://ai.allio.agency/feeds/cian_mos_studiya1_komnatnayaevro_2_k2_komnatnayaevro_3_k3_komnatnayaevro_4_k4_komnatnayaevro_5_k_1.xml',
    # ЛОТ от Аквилон — фид в формате Яндекс.Недвижимости (realty-feed), разбирается parse_yandex
    'https://ai.allio.agency/feeds/yandex_mos_studiyaevro_5_k1_komnatnayaevro_2_k2_komnatnayaevro_3_k3_komnatnayaevro_4_kevro_6_k_1.xml',
]
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
OUT = os.path.join(ROOT, 'flats.json')
PHOTOS = os.path.join(ROOT, 'photos')    # облегчённые копии фото ЖК (оригиналы в фиде до 5000 px и 5 МБ)
PLANS = os.path.join(ROOT, 'plans')      # копии планировок квартир
FLOORS = os.path.join(ROOT, 'floors')    # копии поэтажных планов (уменьшенные)
PHOTO_MAX, FLOOR_MAX, MAX_PHOTOS = 1600, 1600, 10
HOLD_DAYS = 10          # сколько дней держать пропавшую квартиру как «Бронь»
MIN_SHARE = 0.5         # если в фиде меньше половины прежних квартир ЖК — считаем фид сломанным
UA = {'User-Agent': 'prostor-catalog/1.0'}
MSK = dt.timezone(dt.timedelta(hours=3))
QUARTER = {'first': 1, 'second': 2, 'third': 3, 'fourth': 4}
DECOR = {'without': 'Без отделки', 'preFine': 'Предчистовая', 'fine': 'Чистовая отделка',
         'fineWithFurniture': 'Отделка с мебелью'}
VIEW = {'street': 'на улицу', 'yard': 'во двор', 'yardAndStreet': 'во двор и на улицу'}

# Данные о ЖК, которых в фиде нет в готовом виде. Ключ — JKSchema/Id. Новый ЖК появится и без этой таблицы.
PROJECTS = {
    '4704846': {'name': 'Бисайд 2.0', 'addr': 'Москва, ЮВАО, Рязанский проспект, уч. 2/25', 'metro': 'Нижегородская', 'walk': 7,
                'url': 'https://msk.group-akvilon.ru/project/akvilon-bisajd-20/'},
    '4623414': {'name': 'Сигнал', 'addr': 'Москва, Сигнальный проезд, вл. 12', 'metro': 'Владыкино', 'walk': 1,
                'url': 'https://msk.group-akvilon.ru/project/akvilon-signal/'},
    '5726240': {'name': 'Нексус', 'addr': 'Москва, ЗАО, Кунцево, ул. Ярцевская, уч. 21/1', 'metro': 'Молодёжная', 'walk': 1,
                'url': 'https://msk.group-akvilon.ru/project/neksus-ot-akvilon/'},
    '4362456': {'name': 'Инди Тауэрз', 'addr': 'Москва, САО, ул. Куусинена, вл. 21, 21А', 'metro': 'Зорге', 'walk': 5,
                'url': 'https://msk.group-akvilon.ru/project/indi-tauerz-ot-akvilon/'},
    '4527975': {'name': 'ЛОТ', 'addr': 'Москва, ЮАО, Даниловский район, Жуков проезд, 21', 'metro': 'Павелецкая', 'walk': 10,
                'url': 'https://msk.group-akvilon.ru/project/lot-ot-akvilon/'},
}
YDECOR = {'без отделки': 'Без отделки', 'предчистовая': 'Предчистовая', 'чистовая': 'Чистовая отделка',
          'под ключ': 'Чистовая отделка', 'white box': 'Предчистовая'}
# ЖК, где все квартиры продаются в предчистовой отделке (в фиде у Бисайда стоит «чистовая»)
BASE_PREFINE = {'4704846'}
# Бисайд 2.0: скидка при любой оплате — от цены на сайте минус стоимость k м² (студия/1к/евро-2 — 1 м²,
# евро-3 — 2 м², евро-4 — 3 м²; k = число спален), затем −1% и ещё −1%. Округление на каждом шаге, как в Excel.
PROMO_M2 = {'4704846': 'Бисайд 2.0', '4362456': 'Инди Тауэрз', '5726240': 'Нексус', '4527975': 'ЛОТ'}
def promo_m2(f, price):
    k = max(1, int(f.get('r') or 0) - (1 if f.get('eu') else 0))   # по спальням: евро-N — N−1, классика N-комн. — N (в Бисайде все многокомнатные — евро)
    m2 = round(price / f['a'])
    return round(round(round(price - m2 * k) * 0.99) * 0.99), k
HOTEL_TYPES = {'Studio', 'Standard', 'Deluxe', 'Superior', 'Junior Suite'}   # номера апарт-отеля (Сигнал, корпуса 3–4)


def get(url, timeout=120, tries=3):
    last = None
    for i in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=timeout) as r:
                return r.read()
        except Exception as e:  # noqa: BLE001
            last = e
            time.sleep(3 * (i + 1))
    raise RuntimeError(f'Не скачалось: {url}: {last}')


def num(x, cast=float):
    try:
        return cast(float(x))
    except (TypeError, ValueError):
        return None


def short_id(ext):
    """В фиде ID — 40 hex-символов. На сайте — первые 8: их удобно продиктовать и искать."""
    return ext[:8].lower()


def canon_house(jk_name, h):
    """«Аквилон Бисайд 2.0 2 очередь 1 корпус» → «Очередь 2, корпус 1»; «Инди Тауэрз … 2 очередь D.1 корпус» → «Очередь 2, башня D.1»."""
    rest = h.replace(jk_name, '').strip()
    tower = 'Инди' in jk_name
    m = re.match(r'(\d+) очередь\s+(\S+)\s+корпус$', rest)
    if m:
        return f'Очередь {m[1]}, {"башня" if tower else "корпус"} {m[2]}'
    m = re.match(r'(\d+) \((for \w+)\) корпус$', rest)          # Сигнал: «1 (for life) корпус»
    if m:
        return f'Корпус {m[1]} · {m[2]}'
    return rest or h


def resized(url, folder, max_side, fmt='JPEG', min_w=0):
    """Скачивает картинку, уменьшает до max_side и кладёт в folder/<hash>.jpg. Возвращает (путь, ширина, высота) или None."""
    name = hashlib.md5(url.split('?')[0].encode()).hexdigest()[:16] + '.jpg'
    path = os.path.join(folder, name)
    rel = os.path.basename(folder) + '/' + name
    try:
        if os.path.exists(path):
            with Image.open(path) as im:
                return rel, im.width, im.height
        im = Image.open(io.BytesIO(get(url)))
        if im.width < min_w:
            return None
        if im.mode in ('RGBA', 'LA', 'P'):
            im = im.convert('RGBA')
            bg = Image.new('RGB', im.size, (255, 255, 255))
            bg.paste(im, mask=im.split()[-1])
            im = bg
        im = im.convert('RGB')
        im.thumbnail((max_side, max_side), Image.LANCZOS)
        os.makedirs(folder, exist_ok=True)
        im.save(path + '.tmp', 'JPEG', quality=78 if folder == PHOTOS else 84, optimize=True, progressive=True)
        os.replace(path + '.tmp', path)
        return rel, im.width, im.height
    except Exception as e:  # noqa: BLE001
        print(f'Картинка не обработана ({e}): {url}')
        return None


def mirror_plan(url):
    """Планировка квартиры как есть (PNG): plans/<hash>.png. Если не скачалась — исходная ссылка."""
    base = hashlib.md5(url.split('?')[0].encode()).hexdigest()[:16]
    for ext in ('.png', '.jpg'):
        if os.path.exists(os.path.join(PLANS, base + ext)):
            return 'plans/' + base + ext
    try:
        raw = get(url, timeout=30, tries=2)
        if raw[:8] == b'\x89PNG\r\n\x1a\n' and raw[-8:-4] == b'IEND':
            name = base + '.png'
        elif raw[:3] == b'\xff\xd8\xff' and raw.rstrip(b'\0')[-2:] == b'\xff\xd9':
            name = base + '.jpg'
        else:                                   # не картинка или оборвалась
            return url
        path = os.path.join(PLANS, name)
        with open(path + '.tmp', 'wb') as fh:
            fh.write(raw)
        os.replace(path + '.tmp', path)
        return 'plans/' + name
    except Exception:  # noqa: BLE001
        return url


def mirror_floor(url):
    r = resized(url, FLOORS, FLOOR_MAX)
    return r[0] if r else url


def parse_yandex(root):
    """Фид Яндекс.Недвижимости (realty-feed/offer) → те же поля, что и у фидов ЦИАН."""
    ns = {'y': root.tag[1:].split('}')[0]} if root.tag.startswith('{') else None
    def T(o, path):
        if ns:
            path = '/'.join('y:' + p for p in path.split('/'))
        return (o.findtext(path, namespaces=ns) or '').strip() if o is not None else ''
    flats, P = {}, None
    photos, n = collections.Counter(), 0
    offers = root.findall('y:offer', ns) if ns else root.findall('offer')
    for o in offers:
        ext = o.get('internal-id') or ''
        pid = T(o, 'yandex-building-id')
        price = num(T(o, 'price/value'), lambda x: int(float(x)))
        if not ext or not pid or not price:
            continue
        jk = T(o, 'building-name')
        studio = T(o, 'studio') in ('1', 'true', 'да')
        rooms = num(T(o, 'rooms'), int)
        q, y = num(T(o, 'ready-quarter'), int), T(o, 'built-year')
        sec = T(o, 'building-section')
        m = re.match(r'(\S+)\s+корпус$', sec)
        imgs = (o.findall('y:image', ns) if ns else o.findall('image'))
        plan = next((i.text.strip() for i in imgs if i.get('tag') == 'plan' and i.text), None)
        f = {
            'id': short_id(ext), 'p': pid,
            'h': f'Корпус {m[1]}' if m else sec,
            's': '', 'no': T(o, 'location/apartment'),
            'fl': num(T(o, 'floor'), int), 'ff': num(T(o, 'floors-total'), int),
            'r': 0 if studio else rooms, 'eu': 0,
            'a': num(T(o, 'area/value')), 'la': num(T(o, 'living-space/value')), 'ka': num(T(o, 'kitchen-space/value')),
            'pr': price,
            'dec': YDECOR.get(T(o, 'renovation').lower(), T(o, 'renovation').capitalize()),
            'ch': num(T(o, 'ceiling-height')),
            'd': f'{q} кв. {y}' if q and y else (y or ''),
            'dk': int(y) * 10 + q if q and y.isdigit() else 0,
            'img': plan, 'ap': 1 if T(o, 'apartments') in ('1', 'true', 'да') else 0, 'ph': 0,
        }
        if f['ka'] is not None and f['ka'] < 3:
            f['ka'] = None
        wc = T(o, 'bathroom-unit')
        if wc:
            f['wc'] = 1 if 'совмещ' in wc or 'раздель' in wc else num(wc, int)
        flats[f['id']] = f
        if P is None:
            P = {'id': pid, 'jk': jk, 'lat': [], 'lng': [], 'addr': collections.Counter(), 'desc': T(o, 'description')}
        P['lat'].append(num(T(o, 'location/latitude')))
        P['lng'].append(num(T(o, 'location/longitude')))
        P['addr'][T(o, 'location/address')] += 1
        n += 1
        for i in imgs:
            if i.text and '/f551/' in i.text and i.get('tag') != 'plan':
                photos[i.text.strip()] += 1
    if not flats:
        return {}, None
    P['cand'] = [u for u, k in photos.most_common(24) if k >= n * 0.5]
    return flats, P


def parse(raw):
    root = ET.fromstring(raw)
    if root.tag.endswith('realty-feed'):
        return parse_yandex(root)
    flats, P = {}, None
    house_photos = collections.defaultdict(collections.Counter)
    house_n = collections.Counter()
    for o in root.iter('object'):
        ext = o.findtext('ExternalId')
        pid = o.findtext('JKSchema/Id')
        price = num(o.findtext('BargainTerms/Price'), int)
        if not ext or not pid or not price:
            continue
        jk = (o.findtext('JKSchema/Name') or '').strip()
        cnt = num(o.findtext('FlatRoomsCount'), int)
        tp = (o.findtext('JKSchema/House/Flat/FlatType') or '').strip()
        m = re.match(r'Евро (\d)-к', tp)
        if cnt == 9 or tp in ('Студия', 'Studio'):
            r, eu = 0, 0
        elif m:
            r, eu = int(m[1]), 1
        else:
            r, eu = cnt, 0
        q = QUARTER.get(o.findtext('Building/Deadline/Quarter'))
        y = o.findtext('Building/Deadline/Year')
        hname = (o.findtext('JKSchema/House/Name') or '').strip()
        lay = o.findtext('LayoutPhoto/FullUrl')
        floor_imgs = [u.text for u in o.findall('Photos/PhotoSchema/FullUrl') if u.text and '/212e/' in u.text]
        f = {
            'id': short_id(ext),
            'p': pid,
            'h': canon_house(jk, hname),
            's': '',
            'no': o.findtext('JKSchema/House/Flat/FlatNumber') or '',
            'fl': num(o.findtext('FloorNumber'), int),
            'ff': num(o.findtext('Building/FloorsCount'), int),
            'r': r, 'eu': eu,
            'a': num(o.findtext('TotalArea')),
            'la': num(o.findtext('LivingArea')),
            'ka': num(o.findtext('KitchenArea')),
            'pr': price,
            'dec': DECOR.get(o.findtext('Decoration'), ''),
            'ch': num(o.findtext('Building/CeilingHeight')),
            'd': f'{q} кв. {y}' if q and y else (y or ''),
            'dk': int(y) * 10 + q if q and y and y.isdigit() else 0,
            'img': lay,
            'ap': 1 if o.findtext('IsApartments') == 'true' else 0,
            'ph': 1 if o.findtext('IsPenthouse') == 'true' else 0,
        }
        if pid in BASE_PREFINE:     # у застройщика базово предчистовая, чистовая — опция (+45 000 ₽/м², выбирается на сайте)
            f['dec'] = 'Предчистовая'
        if tp in HOTEL_TYPES:
            f['tp'] = tp            # тип номера апарт-отеля: показываем вместо «1-комн.»
        if f['ka'] is not None and f['ka'] < 3:     # в апартаментах Сигнала «кухня 1–2 м²» — это кухонная зона, не показываем
            f['ka'] = None
        v = VIEW.get(o.findtext('WindowsViewType'))
        if v:
            f['view'] = v
        wc = num(o.findtext('CombinedWcsCount'), int)
        if wc:
            f['wc'] = wc
        lg = (num(o.findtext('LoggiasCount'), int) or 0) + (num(o.findtext('BalconiesCount'), int) or 0)
        if lg:
            f['lg'] = lg
        if floor_imgs:
            f['flp'] = floor_imgs[0]
        flats[f['id']] = f
        if P is None:
            P = {'id': pid, 'jk': jk, 'lat': [], 'lng': [], 'addr': collections.Counter(), 'desc': o.findtext('Description') or ''}
        P['lat'].append(num(o.findtext('Coordinates/Lat')))
        P['lng'].append(num(o.findtext('Coordinates/Lng')))
        P['addr'][o.findtext('Address') or ''] += 1
        house_n[f['h']] += 1
        for u in o.findall('Photos/PhotoSchema/FullUrl'):
            if u.text and '/f551/' in u.text:
                house_photos[f['h']][u.text] += 1
    if not flats:
        return {}, None
    # фото ЖК: общие для корпуса картинки (в фиде у каждой квартиры повторяются); сначала самые частые
    order = collections.Counter()
    for h, c in house_photos.items():
        for u, k in c.items():
            if k >= house_n[h] * 0.5:
                order[u] += k
    P['cand'] = [u for u, _ in order.most_common(24)]
    return flats, P


# Страница квартиры на сайте застройщика: msk.group-akvilon.ru/projects/flats/<id>/.
# id берём из открытого списка квартир сайта (/api/flats/) и сопоставляем по ЖК + № квартиры + площади + этажу.
DEV_API = 'https://msk.group-akvilon.ru/api/flats/?city=2&page={}'
DEV_SLUG = {'4704846': 'akvilon-bisajd-20', '4623414': 'akvilon-signal', '5726240': 'neksus-ot-akvilon',
            '4362456': 'indi-tauerz-ot-akvilon', '4527975': 'lot-ot-akvilon'}


def dev_index():
    first = json.loads(get(DEV_API.format(1)))
    pages = first.get('total_pages') or 1
    with concurrent.futures.ThreadPoolExecutor(6) as pool:
        rest = list(pool.map(lambda p: json.loads(get(DEV_API.format(p)))['results'], range(2, pages + 1)))
    idx = collections.defaultdict(list)
    for r in first['results'] + [x for page in rest for x in page]:
        idx[(r.get('project_slug'), str(r.get('number') or '').strip())].append(r)
    return idx


def dev_id(idx, f):
    c = [r for r in idx.get((DEV_SLUG.get(f['p']), str(f.get('no') or '').strip()), [])
         if abs(float(r.get('area') or 0) - (f.get('a') or 0)) < 0.6 and (not f.get('fl') or r.get('floor') == f['fl'])]
    return c[0] if len(c) == 1 else None


def fingerprint(rel):
    with Image.open(os.path.join(ROOT, rel)) as im:
        return list(im.convert('L').resize((16, 9)).getdata())


def build_project(P):
    meta = PROJECTS.get(P['id'], {})
    lat = sorted(x for x in P['lat'] if x)
    lng = sorted(x for x in P['lng'] if x)
    photos, seen = [], []
    with concurrent.futures.ThreadPoolExecutor(6) as pool:
        res = list(pool.map(lambda u: resized(u, PHOTOS, PHOTO_MAX, min_w=1200), P['cand']))
    for r in res:
        # только «картинные» кадры: горизонтальные рендеры и фото, схемы и квадратные карточки пропускаем
        if r and r[1] / r[2] >= 1.3 and r[0] not in photos:
            fp = fingerprint(r[0])            # один и тот же рендер в фиде лежит под разными ссылками
            if any(sum(abs(a - b) for a, b in zip(fp, x)) < 6 * len(fp) for x in seen):
                continue
            seen.append(fp)
            photos.append(r[0])
        if len(photos) >= MAX_PHOTOS:
            break
    addr = re.sub(r'\s+', ' ', P['addr'].most_common(1)[0][0]).strip()
    return {
        'id': P['id'], 'name': meta.get('name', P['jk']), 'full': P['jk'],
        'addr': meta.get('addr', addr),
        'lat': lat[len(lat) // 2] if lat else None, 'lng': lng[len(lng) // 2] if lng else None,
        'metro': meta.get('metro', ''), 'walk': meta.get('walk'), 'url': meta.get('url', ''),
        'photos': photos,
    }


def main():
    local = sys.argv[1:]
    old, old_projects = {}, []
    if os.path.exists(OUT):
        with open(OUT, encoding='utf-8') as fh:
            prev = json.load(fh)
        old = {f['id']: f for f in prev.get('flats', [])}
        old_projects = prev.get('projects', [])

    fresh, projects, broken = {}, [], set()
    for i, url in enumerate(FEEDS):
        try:
            raw = open(local[i], 'rb').read() if i < len(local) else get(url)
            flats, P = parse(raw)
        except Exception as e:  # noqa: BLE001
            print(f'Фид {i + 1} не прочитан: {e}')
            flats, P = {}, None
        pid = P['id'] if P else None
        before = [f for f in old.values() if not f.get('bk') and (pid is None or f['p'] == pid)] if pid else []
        if not flats or (before and len(flats) < len(before) * MIN_SHARE):
            print(f'Фид {i + 1}: {len(flats)} квартир — похоже на сбой, оставляю прежние данные')
            # какой ЖК сломался — определяем по прежним данным: тот, которого нет среди свежих
            broken.add(i)
            continue
        fresh.update(flats)
        projects.append(build_project(P))

    if not fresh:
        sys.exit('Все фиды пустые — файл не меняю')
    ok_pids = {p['id'] for p in projects}
    now = dt.datetime.now(MSK)
    now_s = now.isoformat(timespec='seconds')
    cutoff = now - dt.timedelta(days=HOLD_DAYS)
    try:
        didx = dev_index()
    except Exception as e:  # noqa: BLE001
        print(f'Сайт застройщика не ответил ({e}) — ссылки на квартиры оставляю прежние')
        didx = None
    out, gone, back = [], 0, 0
    for fid, f in fresh.items():
        prev = old.get(fid)
        # цена — как на сайте застройщика: в фидах ЦИАН стоит цена без скидки (на сайте она зачёркнута)
        f['fpr'] = f['pr']                       # цена из фида — для сверки
        row = dev_id(didx, f) if didx is not None else None
        if row:
            f['dev'] = row['id']
            dp, do = int(row.get('price') or 0), int(row.get('original_price') or 0)
            if dp:
                f['pr'] = dp
                if do > dp:
                    f['mp'] = do
        elif prev and prev.get('dev'):           # сайт не ответил — берём прежние ссылку и цену, если фид не менялся
            f['dev'] = prev['dev']
            if prev.get('fpr') == f['fpr']:
                f['pr'] = prev['pr']
                if prev.get('mp'):
                    f['mp'] = prev['mp']
                if prev.get('dp'):
                    f['dp'], f['pk'] = prev['dp'], prev.get('pk')
        if f['p'] == '4704846' and f.get('r', 0) >= 2:
            f['eu'] = 1                          # в Бисайде многокомнатные — европланировки (2к = евро-2)
        if f['p'] in PROMO_M2 and 'dp' not in f and f.get('a'):
            f['dp'] = f['pr']                    # цена на сайте застройщика
            f['pr'], f['pk'] = promo_m2(f, f['dp'])
        if prev and prev.get('bk'):
            back += 1
        f['since'] = (prev or {}).get('since') or now_s
        out.append(f)
    for fid, f in old.items():
        if fid in fresh:
            continue
        if f['p'] not in ok_pids:          # фид этого ЖК сегодня сломан — квартиру не трогаем
            out.append(f)
            continue
        bk = f.get('bk') or now_s
        if dt.datetime.fromisoformat(bk) < cutoff:
            continue
        if not f.get('bk'):
            gone += 1
        f['bk'] = bk
        out.append(f)
    projects += [p for p in old_projects if p['id'] not in ok_pids and any(f['p'] == p['id'] for f in out)]

    # копии планировок и поэтажных планов на сайте; ненужные (проданные квартиры) удаляем
    os.makedirs(PLANS, exist_ok=True)
    os.makedirs(FLOORS, exist_ok=True)
    with concurrent.futures.ThreadPoolExecutor(8) as pool:
        need = [f for f in out if (f.get('img') or '').startswith('http')]
        for f, loc in zip(need, pool.map(mirror_plan, [f['img'] for f in need])):
            f['img'] = loc
        fl_urls = sorted({f['flp'] for f in out if (f.get('flp') or '').startswith('http')})
        fl_map = dict(zip(fl_urls, pool.map(mirror_floor, fl_urls)))
        for f in out:
            if f.get('flp') in fl_map:
                f['flp'] = fl_map[f['flp']]
    for folder, key in ((PLANS, 'img'), (FLOORS, 'flp')):
        used = {os.path.basename(f[key]) for f in out if (f.get(key) or '').startswith(os.path.basename(folder) + '/')}
        for name in os.listdir(folder):
            if name not in used:
                os.remove(os.path.join(folder, name))
    used_ph = {os.path.basename(u) for p in projects for u in p['photos']}
    if os.path.isdir(PHOTOS):
        for name in os.listdir(PHOTOS):
            if name not in used_ph:
                os.remove(os.path.join(PHOTOS, name))

    out.sort(key=lambda f: (f['p'], f['pr']))
    data = {
        'updated': now_s,
        'projects': sorted(projects, key=lambda p: -sum(1 for f in out if f['p'] == p['id'] and not f.get('bk'))),
        'flats': out,
    }
    if os.path.exists(OUT):
        with open(OUT, encoding='utf-8') as fh:
            prev = json.load(fh)
        if prev.get('flats') == json.loads(json.dumps(out, ensure_ascii=False)) and prev.get('projects') == data['projects']:
            print('Изменений нет')
            return
    tmp = OUT + '.tmp'
    with open(tmp, 'w', encoding='utf-8') as fh:
        json.dump(data, fh, ensure_ascii=False, separators=(',', ':'))
    os.replace(tmp, OUT)
    print(f'В продаже {len(fresh)}, новых броней {gone}, вернулись в продажу {back}, '
          f'всего в брони {sum(1 for f in out if f.get("bk"))}, ЖК {len(projects)}'
          + (f', сбойных фидов {len(broken)}' if broken else ''))


if __name__ == '__main__':
    main()
