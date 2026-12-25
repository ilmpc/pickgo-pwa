# Pick&Go 4.4.2 · автокурьер

[Спецификация автокурьера](courier.md) · [Модели и вызовы обработчиков](reference.md)

## Границы проверки

Использован уже скачанный `~/.cache/pickgo/apk/pg.apk`, SHA-256 `f4d2c6f15128ff0bfcf2bfb4d5b9162b022fee225d1c05a81baf6e853d6728a2`. В `out/jadx/resources/AndroidManifest.xml` указаны com.lenta.lentochka_service и 4.4.2. Повторно APK не скачивал. Происхождение именно по методике PureStore подтвердить не удалось. В локальном [PureStore](https://github.com/awdawd324/PureStore) одноимённый файл содержит HTML, клиент RuStore есть в [Ruthenia](https://github.com/venterum/ruthenia) в RuStoreApiImpl.kt. Цепочка получения и подпись издателя независимо не проверены.

Далее пути от `~/.cache/pickgo/out/`. В конце blutter.log есть выгрузка пула и ассемблера Dart 3.11.0 arm64, в blutter/asm доступны обработчики, вызовы и сериализаторы. Это частичная реконструкция raw/lib/arm64-v8a/libapp.so. Адреса ниже относятся к этой сборке. Из-за dedup_instructions несколько моделей могут ссылаться на общий сериализатор. Первичный разбор был статическим. Позже три проверки входа вернули HTTP 403 с HTML. Успешные ответы, обязательность полей и порядок проверок на сервере неизвестны.

Обозначения для поиска в blutter/asm (имена файлов с расширением .dart)

- R — lentochka_service/data/repositories, S — lentochka_service/data/services, P — lentochka_service/presentation.
- T — P/screens_courier_tasks, O — T/order/courier_order_bloc, M — T/multidrop/courier_multidrop_bloc, C — R/courier_tasks_repository.
- J — core_jrpc/src/models/models, D — core_jrpc/src/models/json. Для каждого метода ниже параметры взяты из файлов request/params соответствующего каталога J в snake_case, результаты из response. Исключения отмечены. PP — blutter/pp.txt, смещения pp+.

## Транспорт для всех RPC ниже

`lentochka_service/app/hosts.dart` 0x120a680 содержит picker.api.lenta.com, сетевой профиль также в S/app_settings/network_environment_service 0x1204f20. Основной кандидат — HTTPS на этом хосте. JrpcClient.call (core_jrpc/src/jrpc_client 0x9ca524–0x9ca85c) формирует **POST /jrpc**, jsonrpc «2.0», method, id, params, разбирает result либо error. Путь указан до объединения с baseUrl. Применение конкретного окружения не наблюдалось.

Общий набор из S/dio_client/headers_interceptor, HeadersInterceptor.onRequest 0xd763d4–0xd76704 — DeviceId, MarketingPartnerId, MarketingPartnerKey, Client, SessionToken, App-Version, Timestamp, Qrator-Token. В коде есть партнёрский ключ и константа формирования защитного заголовка. Значения опущены. Наличие токена до входа, минимальный набор и серверная проверка неизвестны. Для gRPC этот список не установлен.

## Смена и доступ

|Экран и действие|RPC, поля и результат|Источник|
|---|---|---|
|Вход, восстановление|authTokenGet(username, password) → token. authPasswordRecovery(username) → sent. Обязательный SMS-шаг не установлен.|P/screens/auth/auth_bloc, R/auth_repository 0x11366f4, 0x1137280, J/auth_token_get и auth_password_recovery|
|Профиль смены, транспорт|В workshift есть resourceType, resourceRole, availableTransport, transport, transportNumber, hubId, isMultiHubCourier. Тип courier или picker. Отдельный тип автокурьера и RPC смены роли не найдены. Гипотеза — courier с выбранной машиной и госномером.|D/work_shift_model, PP 0x118c8, ru.txt selectTransportScreen|
|Настройка смены|staffWorkshiftStart_v2 → step, workshift. Сериализатор J/staff_workshift_start 0x861974 содержит key и value, полный набор шагов неизвестен. В ответе workShiftPeriods, workshiftTimeStart/End, isPersonalScheduleSet, hasPhotoControl. Выбор длительности и перерыва есть, бронирование отдельного слота не подтверждено.|P/screens/work_shift/work_shift_bloc, R/work_shift_repository_release 0xe97204|
|Номер транспорта, сумка, фото формы|staffWorkshiftUpdate_v2(transport_number, bag_number, force) → workshift. uploadWorkshiftPhoto(photoType, photo) → success. Формат фото не установлен.|Тот же репозиторий 0x10a4f20, R/file_uploader_repository_release 0x11f0e8c, J/upload_photo, ru.txt workShiftScreen.selfieHint|

Токен хранит S/token/storage_token_provider. В R/auth_repository отдельного refresh не видно. refreshToken в domain/entities/min_chat/min_chat_auth_response 0x118eaa0 относится к чату. Срок жизни, отзыв и повторный вход требуют подтверждения.

## От выдачи до вручения

В lentochka_service/app/navigation/courier_tasks_route_resolver 0x10b1858 и 0x10b1898 есть две ветки. Сначала описана courier_tasks_nav. Ветку определяет settings.useCourierOrderTasks из appSettingsGet, см. [раздел 2 спецификации](courier.md). Значение для конкретной учётной записи неизвестно.

|Экран и переход|RPC и поля|Доказательство|
|---|---|---|
|Вкладки заданий, магазины и маршрут|courierTasksList(category) → tasks, nextHubInfo. Категории с префиксом COURIER_LIST_CATEGORY_ — MULTI_HUB_TASKS, READY_FOR_DELIVERING, DELIVERING. Самоназначение заказа не подтверждено.|T/tasks/courier_tasks_nav_bloc, C 0x117949c, PP 0x39930|
|Открыть рейс или заказ|getCourierTask(taskId), getCourierTaskOrder(taskId, orderId) → task. Второй сериализатор общий с J/courier_task_order_return_all 0x85c2ac.|C 0x11a9258, 0xb2c7b0, O._fetchTask|
|Ждать сборку, затем забрать готовый заказ|ACCEPTED и PICKING — ожидание. READY → LOADING по «Забрать заказ». Для всех одиночных смен состояния ниже используется **updateCourierTaskOrderState(taskId, orderId, state, returnFullOrders) → task**.|ru.txt courierOrderScreen.*Warning, O 0x11c0834–44, C 0x11686ec, M 0x11a8384|
|Выдача из ячейки, если требуется|Варианты getPackages(order_id), getCell(order_ids), foundCellPackages(order_id, cells), extractPackage(order_id, package_code, number, rack_number, type), extractCellPackages(order_id, cell). Также extractOrder, параметры не установлены. EXTRACTING_STARTED и EXTRACTING_FINISHED существуют, точная последовательность сканов неизвестна.|resolver 0x1179c34, R/packages_repository 0xb28300, 0xb2b510, 0x116a0cc, 0x11f2c04, 0x120130c, 0xdf32b0. J/packages_get делит код с 0x85d4f8|
|Погрузка закончена, выехать|Один заказ → DELIVERING. Для нескольких адресов updateCourierTaskAllOrdersStates(taskId, state) → task с DELIVERING.|O 0x11c02d8–e8, M 0x11a968c–94, C 0x116acf4|
|Навигация и звонок|Кнопка маршрута и долгое нажатие, отдельно звонок клиенту и сборщику. RPC получения номера не установлен. Есть map_launcher и S/call_service/{call_service,vox_call}, makeCall, flutter_voximplant. Прямой номер не гарантирован.|O 0x11c103c, 0x11c0e38, 0x11c0d90, 0x11c0cd0|
|«Я на месте»|→ WAITING_CLIENT.|O 0x11bfbd8–e8|
|Вручение|→ DELIVERED. Для leaveAtTheDoor есть подсказка о фото пакетов, для B2B отдельный экран. API доказательства вручения не установлен. Нельзя считать uploadWorkshiftPhoto таким API.|O 0x11bf138–44, T/client_wishes/courier_client_wishes_bloc._onConfirmationSwiped, T/b2b_finish/courier_b2b_finish_bloc, ru.txt courierClientWishesScreen.bottomInfo|
|Частичный или полный отказ|courierTaskOrderUpdate(taskId, orderId, item со sku и count) либо courierTaskOrderReturnAll(taskId, orderId) → task. Возврат передать сборщику. Обработчик ожидания приёма отправляет RETURNED, фактическое закрытие сверять по task.|O 0x11bda30, 0x11be770, 0x11be06c–78, C 0x11bdd9c, 0x11bebbc, ru.txt courierReturnNoticeScreen.body|

У заказа префикс ORDER_COURIER_TASK_STATE_ (PP 0x22d48), кроме перечисленных есть RETURNING, RETURN_GOODS, FINISHED и резервное unknown. Статус всего задания отдельный (PP 0x22c28) — new, ready, started, delivering, finished, canceled, unknown. Это словари, допустимые переходы сервера из них не следуют. D/courier_task_model содержит taskId, status, isMultidrop, multidropRoutePoints, compactOrders, orders, returnId, returnStatus, redeliveryId, redeliveryStatus. D/courier_order_model содержит id, taskId, deliveryAddress, latitude, longitude, customerInfo, pickerStaffInfo, itemsList, paymentInfo, timeInfoDisplay, state. D/courier_order_delivery_info_model добавляет dontRingDoorbell и leaveAtTheDoor.

### Вторая ветка и исключения

- courier_orders_list — R/courier_orders_repository 0x112e714, orderDeliveryTaskList(category, filter, shopId, showRedelivery) → tasks, nextHubInfo. P/screens_courier/order/courier_order_bloc содержит _onStartDeliveryButtonPressed и _onComingFromTheCarButtonPressed. Не переносить на них автоматически состояния O. Для довоза и возврата R/rework_repository 0x11f98cc–0x11fd5b4 содержит returningGet, redeliveryGet, updateReturningStatus и updateRedeliveryStatus (J/re_return_get — id, модели обновления — id, status). redeliveryGet также передаёт id через общий сериализатор 0x860334.
- Не оплачено — приостановить доставку и ждать обновления списка (ru.txt courierOrderScreen.unpaidWarningText). В общем R/order_repository_release 0xb10bbc и 0xdf5d24 есть orderPaymentCheck(orderId) → popup и orderPaymentReassign(orderId), общий сериализатор 0x85e0b0. Вызов курьером, приём наличных и выдача фискального чека не доказаны. generateQRByOrder в R/order_qr_code_repository 0x12028e0 сам по себе этого не устанавливает.
- Завершение смены вручную не установлено. Проверять workshiftTimeEnd и isEnabled (D/work_shift_model). P/screens/salary_statistics/salary_statistics_bloc, R/statistic_repository_release 0x11ee6f0, 0x11ed794 и J/statistic — getWorkshiftList(start, end), формат yyyy-MM-dd, затем getWorkshiftStatistics(shift_id).
- Сборка исключена. У сборщика отдельные pickerTasks и updatePickerTaskOrderState (R/order_repository_release 0x10abda8, 0x1068bac), R/picker_tasks_repository. Пересечение — готовность, выдача пакетов, контакт и обратная приёмка.

## События и координаты

- S/grpc_service/grpc_service.init 0x10b25f0, bind 0x10b2a04, grpc_notification_mapper и app/grpc_hosts 0x120a438 указывают на pickerapp-notifier-grpc.lenta.tech. O._onOrderStatusChangedNotificationReceived и _subscribeToAutoRefreshEvents поддерживают обновление. Отдельный WebSocket заказов и контракт подписки не подтверждены.
- R/auth_repository 0x10d2fa4, 0xc12fb8 — notificationPushTokenSave(pushToken), notificationPushTokenRemove (параметры не установлены), J/notification_push_token_save, S/notification_service и пакет firebase_messaging.
- S/sensors/location_service 0x9ca474–0x9ca4ac — courierTrackingUpdate(point, direction, speed), внутри point — lat и lon (D/order_point_model 0x85ed4c), J/courier_postition_log (так в выгрузке). В AndroidManifest.xml есть GeolocatorLocationService типа location и отдельный ForegroundService типа remoteMessaging|dataSync. Частота, работа при блокировке и обязательность непрерывного трека не доказаны. Проверка фиктивных координат — lentochka_service/domain/services/geo_location_checker/geo_location_checker 0x113fad4.
