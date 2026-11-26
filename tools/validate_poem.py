#!/usr/bin/env python3
"""يفحص ملف منظومة بصيغة tasmee3-poem/1 ويطبع تقريرًا للمراجعة.
الاستعمال: python3 tools/validate_poem.py data/<file>.json
"""
import json, re, sys

TASHKEEL = re.compile(r'[ؐ-ًؚ-ٰٟۖ-ۭـ]')

def norm(s):
    s = TASHKEEL.sub('', s)
    for a, b in (('أ', 'ا'), ('إ', 'ا'), ('آ', 'ا'), ('ٱ', 'ا'), ('ى', 'ي'), ('ة', 'ه'), ('ؤ', 'و'), ('ئ', 'ي')):
        s = s.replace(a, b)
    return re.sub(r'[^ء-ي\s]', '', s).split()

def main(path):
    p = json.load(open(path, encoding='utf-8'))
    errors, warns = [], []
    if p.get('format') != 'tasmee3-poem/1': errors.append('format يجب أن يكون tasmee3-poem/1')
    for k in ('id', 'title', 'abyat'):
        if not p.get(k): errors.append(f'الحقل {k} مفقود')
    if p.get('id') and not re.fullmatch(r'[a-z0-9-]+', p['id']): errors.append('id: حروف لاتينية صغيرة وأرقام وشرطة فقط')
    ab = p.get('abyat', [])
    lens = []
    seen = {}
    for i, b in enumerate(ab, 1):
        s1, s2 = (b.get('s1') or '').strip(), (b.get('s2') or '').strip()
        if not s1: errors.append(f'البيت {i}: الشطر الأول فارغ')
        if not s2: warns.append(f'البيت {i}: لا شطر ثانيًا (تأكد إن كان بيتًا مشطورًا)')
        if re.search(r'[0-9٠-٩]', s1 + s2): warns.append(f'البيت {i}: فيه أرقام (ترقيم أو حاشية؟)')
        if re.search(r'[\(\)\[\]«»]', s1 + s2): warns.append(f'البيت {i}: فيه أقواس (تحقق أنها من النص)')
        n = len(norm(s1)) + len(norm(s2)); lens.append(n)
        key = ' '.join(norm(s1 + ' ' + s2))
        if key in seen: warns.append(f'البيت {i}: مكرر مع البيت {seen[key]}')
        seen[key] = i
        if s1 and not TASHKEEL.search(s1): warns.append(f'البيت {i}: بلا تشكيل')
    if lens:
        avg = sum(lens) / len(lens)
        for i, n in enumerate(lens, 1):
            if n < avg * 0.5 or n > avg * 1.7:
                warns.append(f'البيت {i}: طوله ({n} كلمة) بعيد عن المتوسط ({avg:.1f}) — ربما دُمج بيتان أو انقسم بيت')
    prev = 0
    for c in p.get('chapters', []):
        if not c.get('title'): errors.append('باب بلا عنوان')
        if c.get('from', 0) != prev + 1: warns.append(f'الباب «{c.get("title")}» يبدأ من {c.get("from")} والمتوقع {prev + 1}')
        if c.get('to', 0) < c.get('from', 1) or c.get('to', 0) > len(ab): errors.append(f'الباب «{c.get("title")}»: مدى غير صحيح')
        prev = c.get('to', prev)
    if p.get('chapters') and prev != len(ab): warns.append(f'الأبواب تنتهي عند {prev} وعدد الأبيات {len(ab)}')
    print(f'العنوان: {p.get("title")} | الأبيات: {len(ab)} | الأبواب: {len(p.get("chapters", []))}')
    for e in errors: print('✗', e)
    for w in warns: print('⚠', w)
    print('النتيجة:', 'سليم' if not errors else 'فيه أخطاء')
    sys.exit(1 if errors else 0)

if __name__ == '__main__':
    main(sys.argv[1])
