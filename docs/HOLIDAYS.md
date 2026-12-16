# Новый год

В версии 1.0.0 в каталог включены 203 праздничных эпизодов из 38 сериалов.
Это редакционная подборка рождественских и новогодних сюжетов. На экране
видны только совпадения с локальным избранным текущего профиля. Удаление сериала
из избранного убирает его из праздничного раздела.

Короткое OK на обложке запускает праздничные выпуски одного сериала по порядку.
Долгое OK позволяет выбрать, с какой серии начать. «Вперемешку» перемешивает все
подходящие серии из избранного один раз без повторов. В плеере ↓ пропускает
текущую серию, Back завершает очередь. После последней серии снова откроется
раздел. Прогресс, отметки, ряд «Продолжить» и передача позиций не участвуют.

## Как обновить список

В [app/holiday-catalog.js](../app/holiday-catalog.js) ключом служит `sid` Soap4me,
значением — пары номеров сезона и серии. Сверяйте название эпизода и русскую
озвучку в `GET /episodes/{sid}/`. Номера на разных платформах расходятся.
У американского «Офиса» праздничный выпуск пятого сезона в Soap4me идёт под
номером 10, в третьем и седьмом сезонах есть двойные выпуски. У «Как я встретил
вашу маму» обе части The Final Page лежат в одной серии 8×11. Сервис также
использует номер 0 для некоторых спецвыпусков.

В приложение не включаются ссылки на видео, описания и ответы API. При запуске
каждого сериала в очереди список серий проверяется заново. Отсутствующие выпуски
и серии без русской озвучки пропускаются. Ошибка загрузки останавливает очередь.

## Источники и сверка от 16 декабря 2026 года

| Сериал | sid | Серий | Источники сюжетов и нумерации |
|---|---:|---:|---|
| 2 Broke Girls | 268 | 2 | [en.wikipedia.org](https://en.wikipedia.org/wiki/List_of_United_States_Christmas_television_episodes) · [2brokegirls.fandom.com](https://2brokegirls.fandom.com/wiki/And_the_High_Holidays) · [thetvdb.com](https://thetvdb.com/series/2-broke-girls/allseasons/official) |
| 30 Rock | 158 | 4 | [en.wikipedia.org](https://en.wikipedia.org/wiki/List_of_United_States_Christmas_television_episodes) |
| ALF | 175 | 1 | [en.wikipedia.org](https://en.wikipedia.org/wiki/List_of_United_States_Christmas_television_episodes) |
| American Dad | 48 | 13 | [adultswim.com](https://www.adultswim.com/videos/american-dad) · [elisworld.tv](https://elisworld.tv/cartoons/american-dad/christmas-specials/) · [en.wikipedia.org](https://en.wikipedia.org/wiki/List_of_United_States_Christmas_television_episodes) |
| Black Mirror | 144 | 1 | [en.wikipedia.org](https://en.wikipedia.org/wiki/White_Christmas_%28Black_Mirror%29) |
| Bones | 87 | 3 | [en.wikipedia.org](https://en.wikipedia.org/wiki/List_of_United_States_Christmas_television_episodes) |
| Brooklyn Nine-Nine | 388 | 4 | [thetvdb.com](https://thetvdb.com/series/brooklyn-nine-nine/allseasons/official) · [comicbook.com](https://comicbook.com/tv-shows/list/all-4-christmas-episodes-of-brooklyn-nine-nine-ranked/) |
| Chuck | 295 | 2 | [en.wikipedia.org](https://en.wikipedia.org/wiki/List_of_United_States_Christmas_television_episodes) |
| Community | 77 | 4 | [wegotthiscovered.com](https://wegotthiscovered.com/tv/here-are-the-best-christmas-episodes-of-community/) |
| Doctor Who | 66 | 14 | [en.wikipedia.org](https://en.wikipedia.org/wiki/List_of_Doctor_Who_Christmas_and_New_Year%27s_specials) |
| Everybody Hates Chris | 70 | 4 | [en.wikipedia.org](https://en.wikipedia.org/wiki/List_of_Everybody_Hates_Chris_episodes) · [paramountplus.com](https://www.paramountplus.com/shows/everybody_hates_chris/episodes/3/) |
| Family Guy | 10 | 12 | [disneyplus.com](https://www.disneyplus.com/explore/articles/family-guy-holiday-special) · [en.wikipedia.org](https://en.wikipedia.org/wiki/Da_Boom) |
| Friends | 15 | 11 | [youtube.com](https://www.youtube.com/watch?v=jFY4GTFFY3Y) · [en.wikipedia.org](https://en.wikipedia.org/wiki/Friends_season_5) · [cheatsheet.com](https://www.cheatsheet.com/entertainment/how-many-friends-new-years-episodes-are-there.html/) |
| Futurama | 9 | 5 | [itsastampede.com](https://itsastampede.com/2025/12/11/list-of-futurama-christmas-episodes/) · [en.wikipedia.org](https://en.wikipedia.org/wiki/The_Futurama_Holiday_Spectacular) · [en.wikipedia.org](https://en.wikipedia.org/wiki/Space_Pilot_3000) |
| Glee | 101 | 4 | [en.wikipedia.org](https://en.wikipedia.org/wiki/List_of_United_States_Christmas_television_episodes) |
| Gossip Girl | 123 | 1 | [en.wikipedia.org](https://en.wikipedia.org/wiki/List_of_United_States_Christmas_television_episodes) |
| House M.D. | 1 | 4 | [en.wikipedia.org](https://en.wikipedia.org/wiki/List_of_United_States_Christmas_television_episodes) |
| How I Met Your Mother | 19 | 8 | [parlournews.com](https://parlournews.com/how-i-met-your-mother-every-christmas-episode/) · [episodegadget.com](https://episodegadget.com/how-i-met-your-mother-new-years-eve-episodes) · [thetvdb.com](https://thetvdb.com/series/how-i-met-your-mother/allseasons/official) |
| Mike & Molly | 138 | 4 | [thetvdb.com](https://www.thetvdb.com/series/mike-and-molly/allseasons/official) |
| Modern Family | 67 | 8 | [thetvdb.com](https://www.thetvdb.com/series/modern-family/allseasons/official) · [hulu.com](https://www.hulu.com/hub/modern_family_holiday_episodes) · [tvguide.com](https://www.tvguide.com/tvshows/modern-family/episodes-season-4/1030029982/) |
| New Girl | 95 | 4 | [themenight.tv](https://themenight.tv/christmas/new-girl) · [play.google.com](https://play.google.com/store/tv/show?cdid=tvseason-7x2N8DpoHTizfh8Cx6e65g&gdid=tvepisode-eA5R9IjxwBg&id=R5_usBNWPO8) |
| Parks and Recreation | 260 | 3 | [peacocktv.com](https://www.peacocktv.com/blog/all-time-classic-christmas-episodes-to-binge-this-holiday-season) · [themenight.tv](https://themenight.tv/christmas/parks-and-recreation) |
| Raising Hope | 128 | 4 | [thetvdb.com](https://thetvdb.com/series/raising-hope/allseasons/official) · [imdb.com](https://www.imdb.com/title/tt2107311/movieconnections/) |
| Rick and Morty | 408 | 3 | [episodegadget.com](https://episodegadget.com/show/rick-and-morty) · [en.wikipedia.org](https://en.wikipedia.org/wiki/List_of_United_States_Christmas_television_episodes) |
| Scrubs | 58 | 3 | [peacocktv.com](https://www.peacocktv.com/blog/all-time-classic-christmas-episodes-to-binge-this-holiday-season) · [denofgeek.com](https://www.denofgeek.com/tv/christmas-tv-comedy-episodes-list-where-to-stream-friends-the-office-and-more/) · [scrubs.fandom.com](https://scrubs.fandom.com/wiki/My_Monster) |
| South Park | 20 | 11 | [itsastampede.com](https://itsastampede.com/2022/09/18/list-of-south-park-christmas-episodes/) · [en.wikipedia.org](https://en.wikipedia.org/wiki/Are_You_There_God%3F_It%27s_Me%2C_Jesus) · [southpark.cc.com](https://southpark.cc.com/news/lwxd6g/episode-1810-happyholograms-press-release) · [tv.apple.com](https://tv.apple.com/us/episode/the-crap-out/umc.cmc.3oadpvuka436zehh2zno8ge8e?showId=umc.cmc.1n9fnkfiemhayikewq5xitzn6) |
| Supernatural | 8 | 1 | [en.wikipedia.org](https://en.wikipedia.org/wiki/List_of_United_States_Christmas_television_episodes) |
| Ted Lasso | 1276 | 1 | [en.wikipedia.org](https://en.wikipedia.org/wiki/List_of_United_States_Christmas_television_episodes) |
| Ted | 1936 | 1 | [peacocktv.com](https://www.peacocktv.com/watch-online/tv/ted/9037041665927255112/seasons/1/episodes/loud-night-episode-6/0766e328-812c-305d-81d9-f53a89c9f660) · [thetvdb.com](https://thetvdb.com/series/ted/allseasons/official) · [nowtv.com](https://www.nowtv.com/watch/ted/iYEQZ1vXy2Nqzh8ekfyFiJ/seasons/1/episodes/loud-night-episode-7/A5EK5anvvYyiRE4Dz6PzS) |
| The Bear | 1645 | 1 | [en.wikipedia.org](https://en.wikipedia.org/wiki/List_of_United_States_Christmas_television_episodes) |
| The Big Bang Theory | 12 | 8 | [the-big-bang-theory.com](https://the-big-bang-theory.com/episodeguide/list/1/Christmas-Episodes/) · [en.wikipedia.org](https://en.wikipedia.org/wiki/The_Big_Bang_Theory_season_4) · [en.wikipedia.org](https://en.wikipedia.org/wiki/The_Big_Bang_Theory_season_11) · [denofgeek.com](https://www.denofgeek.com/tv/christmas-tv-comedy-episodes-list-where-to-stream-friends-the-office-and-more/) |
| The Last Man on Earth | 485 | 1 | [en.wikipedia.org](https://en.wikipedia.org/wiki/List_of_United_States_Christmas_television_episodes) |
| The Middle | 154 | 12 | [thetvdb.com](https://www.thetvdb.com/series/the-middle/allseasons/official) · [peacocktv.com](https://www.peacocktv.com/watch-online/tv/the-middle/5225225821611903112/seasons/3/episodes/year-of-the-hecks-episode-12/10751271-56b8-3a75-b3e3-0c9b30c29f6c) · [thetvdb.com](https://thetvdb.com/series/the-middle/seasons/official/9) |
| The O.C. | 43 | 4 | [en.wikipedia.org](https://en.wikipedia.org/wiki/List_of_United_States_Christmas_television_episodes) |
| The Office | 170 | 10 | [peacocktv.com](https://www.peacocktv.com/blog/all-time-classic-christmas-episodes-to-binge-this-holiday-season) · [peacocktv.com](https://www.peacocktv.com/watch-online/tv/the-office/4902514835143843112/seasons/7/episodes/ultimatum-episode-13/41962e91-f538-35be-a829-0cf27cfc6c5c) · [denofgeek.com](https://www.denofgeek.com/tv/christmas-tv-comedy-episodes-list-where-to-stream-friends-the-office-and-more/) · [thetvdb.com](https://thetvdb.com/series/the-office-us/allseasons/official) |
| The Simpsons | 52 | 19 | [simpsonswiki.com](https://simpsonswiki.com/wiki/Category:Christmas_episodes) · [en.wikipedia.org](https://en.wikipedia.org/wiki/List_of_United_States_Christmas_television_episodes) · [documentarytube.com](https://www.documentarytube.com/blog/the-simpsons-christmas-episodes-in-chronological-order-a-watchlist/) · [en.wikipedia.org](https://en.wikipedia.org/wiki/O_C%27mon_All_Ye_Faithful) |
| The X-Files | 13 | 1 | [en.wikipedia.org](https://en.wikipedia.org/wiki/List_of_United_States_Christmas_television_episodes) |
| Two and a Half Men | 102 | 7 | [stan.com.au](https://www.stan.com.au/watch/two-and-a-half-men-christmas) · [itv.com](https://www.itv.com/watch/two-and-a-half-men/2a2748/2a2748a0254) |
