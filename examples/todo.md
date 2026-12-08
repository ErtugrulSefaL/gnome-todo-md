# Yoğun bir haftanın Todo MD listesi

Bu dosyanın bir kopyasını Todo MD'de aç. Tarihler Aralık 2026 örnek haftasına
ait. Gelecekteki başlangıç, bildirim veya kaçırılan tekrar senaryosu için
kopyadaki tarihleri test gününe göre ayarla. Kayıtlı filtreler Markdown'da
bulunmaz. Bunları paneldeki `Filters` grubunda oluştur.

- [ ] Hafta planını ekip takvimiyle karşılaştır @starred(1)
- [x] Bir önceki haftanın açık tutanaklarını arşivle

## İş — Ürün ve sürüm

Pilot ekip için sürüm özeti ve müşteri onayı aynı gün tamamlanmalı.

- [ ] Pilot ekibe sürüm notlarını gönder @due(2026-12-07 at 17:30) @notify(before=due,offset=2h) @starred(1) @notifyid(622b5935-dd71-43e0-9664-4e6480e1aadc)
- [ ] Pilot sürümde karşılama akışını, düşük bağlantı hızındaki hata mesajlarını ve mobil tarayıcıda kapanan kayıt formunu baştan sona kontrol et
- [ ] Sunum taslağını güncelle @due(2026-12-08) @context(team)
- [ ] Veri dışa aktarma metnini düzenle @start(2026-12-07) @due(2026-12-09 at 11:15)
- [ ] Müşteri randevusunu teyit et @due(2026-12-09 at 11:15)
- [x] Pilot ekip geri bildirim formunu yayınla @due(2026-12-04) @starred(1)
- [ ] Haftalık sürüm takibini kapat @due(2026-12-11 at 16:00) @repeat(every=7d,by=due,anchor=2026-12-11)

## İş — Müşteri ve operasyon

- [ ] Sunum taslağını güncelle @due(2026-12-07 at 10:00) @context(client) @starred(1)
- [ ] Destek ekibiyle vardiya notlarını paylaş @start(2026-12-06) @repeat(every=1d,by=start,anchor=2026-12-06) @notify(from=start,time=09:00,every=1d) @notifyid(dafee8b8-76fc-45d6-9208-b9ecddb9fc54)
- [ ] Operasyon toplantısı için sayıları birleştir @due(2026-12-08 at 14:00) @notify(before=due,offset=1d&before=due,offset=2h) @notifyid(d65b5926-9604-45cc-a6ba-71425b2fdfec)
- [x] Aralık müşteri listesi doğrulandı
- [ ] Tedarikçiye teslim adresini gönder

## Üniversite — Dersler ve proje ekibi

- [ ] Laboratuvar teslim dosyasını yükle @due(2026-12-10 at 23:59) @starred(1)
- [ ] Ekiple prova toplantısı yap @start(2026-12-08) @due(2026-12-09) @notify(on=2026-12-08 at 18:00) @notifyid(f27ab9b8-a996-453e-b822-6e492f79f6c7)
- [ ] Ders notlarındaki bellek yönetimi örneklerini çöz
- [x] Ödevin ilk taslağını ekip klasörüne koy
- [ ] Kütüphane kaynakçasını güncelle

## Ev ve haftalık işler

- [ ] Su filtresini kontrol et @start(2026-12-05) @repeat(every=3d,by=start,anchor=2026-12-05)
- [ ] Bitkileri sula @due(2026-12-05 at 20:00) @repeat(every=1d,by=due,anchor=2026-12-05)
- [ ] Bina toplantısının gündemini oku @due(2026-12-13)
- [ ] Mutfak alışverişi: kahve, yoğurt, soğan ve fırın kâğıdı
- [x] Arızalı masa lambasının ampulünü değiştir

## Sağlık ve aile

- [ ] Diş hekimi randevusunu takvime ekle @due(2026-12-09 at 08:30) @starred(1)
- [ ] Aile ziyareti için dönüş saatini teyit et
- [x] Spor salonu üyeliğinin bitiş tarihini kontrol et

## Bütçe ve abonelikler

- [ ] Kira dekontunu sakla @due(2026-12-31 at 10:00) @repeat(every=1mo,by=due,anchor=2026-12-31) @notify(before=due,offset=2d) @notifyid(aaa6dc50-9ccb-46b8-9a51-306816d16691)
- [ ] Ortak harcamaları hesapla @due(2026-12-15)
- [x] İnternet faturasını öde @due(2026-12-05)

## Ulaşım, tatil ve başka şehirdeki toplantı hazırlıkları

- [ ] Erken tren için alternatif güzergâhları karşılaştır @starred(1)
- [ ] Toplantı adresi ve giriş bilgisini tek notta topla @due(2026-12-12 at 12:00)
- [ ] Dönüş bileti iade koşullarını kontrol et
- [x] Otel rezervasyonunu teyit et

## Arşiv — tamamı bitmiş

- [x] Kasım etkinliği katılımcı listesini teslim et
- [x] Sözleşmenin imzalı kopyasını arşivle

## Bekleyen talepler — henüz görev yok

## Test kopyası — etiket onarımı

Bu bölümde hatalı ve yinelenen etiketler bilinçli. `Clear`, `Replace all`
ve `Cancel` denemeleri için kullan.

- [ ] Son tarihi iki kez girilmiş kargo kaydını düzelt @due(2026-12-10) @due(2026-12-11)
- [ ] Olmayan bir takvim gününe atanmış randevuyu düzelt @due(2026-02-30)
- [ ] Başlangıcı son tarihinden sonraya girilmiş işi incele @start(2026-12-15) @due(2026-12-12)
- [ ] Takvim dayanağı eksik tekrar kuralını onar @repeat(every=1d,by=due,anchor=2026-12-05)
- [ ] Yanlış bildirim kuralını onar @notify(not-a-rule)
