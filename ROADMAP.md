# Дорожная карта Soap4Samsung

[Общий план в GitHub](https://github.com/xmatic-squad/soap4samsung/issues/3) · [Прогресс по версиям](https://github.com/xmatic-squad/soap4samsung/milestones) · [История выпусков](CHANGELOG.md)

После [1.0.0](https://github.com/xmatic-squad/soap4samsung/releases/tag/v1.0.0) первый приоритет — быстро включить
любимый сериал, продолжить начатое или запустить свой телеканал с пульта.
Сохраняем квадратные обложки, компактную сетку, работу на Tizen 5.5
и просмотр без компьютера. Интерфейс остаётся без внешних JS-библиотек.

В GitHub у каждой версии есть **Milestone**, а у каждой задачи — критерии
приёмки и ссылки на зависимости. Актуальный состав выпуска и статус работы
видны в Milestones и Issues. Даты пока открыты.

- [P1](https://github.com/xmatic-squad/soap4samsung/issues?q=is%3Aissue+is%3Aopen+label%3AP1) — основные задачи своего этапа.
- [P2](https://github.com/xmatic-squad/soap4samsung/issues?q=is%3Aissue+is%3Aopen+label%3AP2) — улучшения, которые можно перенести в следующий выпуск.
- [research](https://github.com/xmatic-squad/soap4samsung/issues?q=is%3Aissue+is%3Aopen+label%3Aresearch) — проверка возможностей с решением о дальнейшей разработке.
- [candidate](https://github.com/xmatic-squad/soap4samsung/issues?q=is%3Aissue+is%3Aopen+label%3Acandidate) — реализация при положительном результате исследования.

## [1.1.0 · Ежедневный просмотр](https://github.com/xmatic-squad/soap4samsung/milestone/1)

Параллельно можно разработать [очередь каналов](https://github.com/xmatic-squad/soap4samsung/issues/4), [отдельную историю пересмотра](https://github.com/xmatic-squad/soap4samsung/issues/5) и [таймер сна](https://github.com/xmatic-squad/soap4samsung/issues/6).

| Сценарий | Задачи |
| --- | --- |
| Включить свой телеканал | [#4 Очередь из избранного без недавних повторов](https://github.com/xmatic-squad/soap4samsung/issues/4) · [#12 Свой канал](https://github.com/xmatic-squad/soap4samsung/issues/12) · [#13 «За завтраком», «Комедии», «Перед сном» и «Ностальгия»](https://github.com/xmatic-squad/soap4samsung/issues/13) |
| Пересмотреть сезон и следить за новыми сериями | [#5 Независимые пересмотры и статистика](https://github.com/xmatic-squad/soap4samsung/issues/5) · [#7 Свежие выпуски и расписание](https://github.com/xmatic-squad/soap4samsung/issues/7) |
| Выбрать, что посмотреть сегодня | [#8 Главная с общим рядом «Продолжить», рекомендациями и закреплёнными сериалами](https://github.com/xmatic-squad/soap4samsung/issues/8) |
| Смотреть несколько серий подряд | [#6 Таймер сна](https://github.com/xmatic-squad/soap4samsung/issues/6) · [#9 Обратный отсчёт и отмена автоперехода](https://github.com/xmatic-squad/soap4samsung/issues/9) · [#10 Выбор серии в плеере](https://github.com/xmatic-squad/soap4samsung/issues/10) |
| Управлять с дивана | [#11 Быстрые команды пульта](https://github.com/xmatic-squad/soap4samsung/issues/11) · [#14 Обложки в 5, 6 или 7 колонок](https://github.com/xmatic-squad/soap4samsung/issues/14) · [#15 Фокус, загрузка и метки новых серий](https://github.com/xmatic-squad/soap4samsung/issues/15) |

Как и в разделе «Новый год» из 1.0.0, просмотр каналов
не будет менять обычные отметки и позиции. Для пересмотра можно будет завести
отдельный цикл, сохранив предыдущую историю.

## [1.2.0 · Коллекции и стабильность](https://github.com/xmatic-squad/soap4samsung/milestone/2)

| Сценарий | Задачи |
| --- | --- |
| Собрать личную библиотеку | [#16 Папки профиля](https://github.com/xmatic-squad/soap4samsung/issues/16) · [#17 Скрытие и возврат карточек](https://github.com/xmatic-squad/soap4samsung/issues/17) |
| Понять причину остановок | [#18 Экран Info, история замеров, доступность API, сайта и CDN](https://github.com/xmatic-squad/soap4samsung/issues/18) |
| Продолжить после сбоя | [#19 Восстановление позиции](https://github.com/xmatic-squad/soap4samsung/issues/19) · [#20 Выбор качества](https://github.com/xmatic-squad/soap4samsung/issues/20) · [#21 Предложение снизить качество при буферизации](https://github.com/xmatic-squad/soap4samsung/issues/21) |
| Быстрее перейти к серии | [#22 Пропуск заставки и пересказа по интервалам сезона](https://github.com/xmatic-squad/soap4samsung/issues/22) |
| Настроить внешний вид | [#23 Ночная тема и сезонные акценты](https://github.com/xmatic-squad/soap4samsung/issues/23) · [#24 Аватары профилей](https://github.com/xmatic-squad/soap4samsung/issues/24) |

При обрыве связи плеер сможет один раз повторить запуск автоматически.
Для перехода на более низкое качество потребуется подтверждение с пульта.

## [1.3.0 · Перенос данных и телефон](https://github.com/xmatic-squad/soap4samsung/milestone/3)

В первую очередь нужны [#25 экспорт данных профиля](https://github.com/xmatic-squad/soap4samsung/issues/25) и [#26 восстановление с проверкой копии](https://github.com/xmatic-squad/soap4samsung/issues/26). Сеансы входа и ключи в копию не входят.

| Направление | Что проверить | Что зависит от результата |
| --- | --- | --- |
| Синхронизация | [#27 Что доступно через Soap4me и личное хранилище](https://github.com/xmatic-squad/soap4samsung/issues/27) | [#28 Добровольный обмен и разрешение конфликтов](https://github.com/xmatic-squad/soap4samsung/issues/28) |
| Телефон | [#29 Связь с Tizen по QR-коду в домашней сети](https://github.com/xmatic-squad/soap4samsung/issues/29) | [#30 Подключение и отзыв доступа](https://github.com/xmatic-squad/soap4samsung/issues/30) · [#31 Поиск, диктовка и избранное](https://github.com/xmatic-squad/soap4samsung/issues/31) · [#32 Управление плеером](https://github.com/xmatic-squad/soap4samsung/issues/32) |

В 1.0.0 уже есть [передача позиции серии на сайт](README.md#профили-и-продолжение-на-другом-устройстве).
Для расширения обмена нужно проверить каждое направление отдельно,
включая работу без сети и сохранность явных локальных отметок.

## [2.0.0 · Возможные направления](https://github.com/xmatic-squad/soap4samsung/milestone/4)

На этом этапе планируем принять два независимых решения.

- [#33 Нужен ли дополнительный сервер](https://github.com/xmatic-squad/soap4samsung/issues/33) для связи между устройствами
  и какие функции оправдают его обслуживание.
- [#34 Какие платформы Smart TV стоит поддерживать](https://github.com/xmatic-squad/soap4samsung/issues/34) с учётом пульта,
  плеера, установки и возможности проверять изменения на реальном ТВ.

Состав 2.0.0 определим по результатам этих исследований.

## Как обновлять план

При изменении приоритета или версии обновляем метку и Milestone задачи.
Если меняется цель этапа, обновляем и эту страницу. После публикации
пакета переносим итог в [историю выпусков](CHANGELOG.md) и закрываем
Milestone, распределив оставшиеся задачи по будущим версиям.

[Как выбрать задачу и предложить изменение](CONTRIBUTING.md) · [Сборка и проверки](docs/DEVELOPMENT.md)
