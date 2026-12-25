# Справочник моделей и вызовов Pick&Go 4.4.2

Приложение к [сценариям](courier.md). Пути от `~/.cache/pickgo/out/blutter/asm/`. Справочник собран из статических ссылок на поля и прямых вызовов. Это ориентиры в ассемблере. Они не задают обязательность, порядок выполнения веток, типы или допустимые комбинации. Пропущены непрямые вызовы и часть общих сериализаторов.

## Имена полей

В таблице указано первое смещение строкового ключа в файле под `core_jrpc/src/models/`. В одном файле могут быть вложенные объекты. Регистр и подчёркивания значимы. Имена полей с токенами приведены без значений.

|Файл .dart|Смещение|Ключи|
|---|---|---|
| `json/app_settings_model` | 0xb56884 | `isWorkshiftSwitchEnabled`, `isBarcodeScanRequired`, `promoText`, `promoTitle`, `deliveryConfirmDistance`, `isRedesignEnabled`, `missingReasons`, `pickerLearnCourseUrl`, `courierLearnCourseUrl`, `reasonsProblematicMarking`, `isPackagingStatusEnabled`, `isPlacingStatusEnabled`, `isTestBForPacking`, `externalLinks`, `missingPalletsReasons`, `isNeedUseNotifier`, `usePickerOrderTasks`, `useCourierOrderTasks`, `pickerappMinChatToken`, `notifierGrpcHost`, `minChatHost`, `packingPackagesPerCell` |
| `json/work_shift_model` | 0xe974ec | `isEnabled`, `isEnabledForTk`, `hubId`, `isPersonalScheduleSet`, `lunchTime`, `hasLunch`, `smokeBreakTime`, `transport`, `workshiftTimeEnd`, `workshiftTimeStart`, `isLunchEditable`, `resourceType`, `hubInfo`, `staffInfo`, `availableTransport`, `workShiftPeriods`, `resourceRole`, `hasBagNumber`, `hasTransportNumber`, `hasPhotoControl`, `transportNumber`, `bagNumber`, `isMultiHubCourier` |
| `json/work_shift_step_model` | 0xe973d0 | `key`, `value`, `values`, `title`, `btnText`, `message` |
| `json/work_shift_staff_info_model` | 0xe987bc | `name`, `phone`, `userId`, `learnCourseCompleted`, `showStatistics`, `showStaffStatisticsByHub`, `knowledgeBaseUrl`, `retailBrand` |
| `json/work_shift_hub_info_model` | 0xe98948 | `name`, `openTime`, `closeTime`, `isAllowIndividualSchedule`, `lunchesList`, `workshiftEndList`, `workShiftIntervals`, `point`, `areaRadiusM`, `regionCode`, `alias` |
| `json/courier_task_model` | 0xb2a050 | `taskId`, `redeliveryId`, `returnId`, `title`, `status`, `deliveryTimeInfo`, `compactOrders`, `orders`, `redeliveryStatus`, `returnStatus`, `isMultidrop`, `multidropRoutePoints` |
| `json/courier_compact_order_model` | 0xb2a9a4 | `orderId`, `title`, `state`, `isPaid`, `customerInfo`, `partnerInfo`, `isB2b`, `hubInfo`, `timeInfoDisplay` |
| `json/courier_order_model` | 0xb2dd9c | `id`, `hubOrderId`, `taskId`, `deliveryAddress`, `latitude`, `longitude`, `comment`, `comments`, `totalWeight`, `state`, `customerInfo`, `paymentInfo`, `timeInfoDisplay`, `deliveryInfo`, `partnerInfo`, `pickerStaffInfo`, `courierTaxiInfo`, `proInfo`, `isB2b`, `itemsList`, `hubInfo` |
| `json/courier_order_delivery_info_model` | 0xb2ebb8 | `dontRingDoorbell`, `leaveAtTheDoor` |
| `json/courier_order_time_info_display_model` | 0xb2ec84 | `arrivalTime`, `arrivalTimePlan`, `assembleTimeRemain`, `beginComplectationTime`, `beginComplectationTimePlan`, `beginDeliveringTime`, `beginDeliveringTimePlan`, `beginLoadingTimePlan`, `createdTime`, `deliveredTime`, `deliveredTimePlan`, `deliveringTimeRemain`, `deliveryFrom`, `deliveryTo`, `endComplectationTime`, `endComplectationTimePlan`, `endLoadingTimePlan`, `returnedToHubTimePlan` |
| `json/delivery_time_info_model` | 0xb2cfac | `courierInterval`, `clientInterval`, `beginComplectationTimePlan`, `endComplectationTimePlan`, `beginLoadingTimePlan`, `endLoadingTimePlan`, `beginDeliveringTimePlan`, `arrivalTimePlan`, `deliveredTimePlan`, `returnedToHubTimePlan` |
| `json/multidrop_route_point_model` | 0xb2d9d4 | `latitude`, `longitude` |
| `json/order_delivery_processing_task_model` | 0x112eb6c | `taskId`, `tmsTaskId`, `redeliveryId`, `redeliveryStatus`, `returnId`, `returnStatus`, `orderId`, `title`, `deliveryTimeInfo`, `orders`, `showInOldDesign`, `retailBrands`, `partnerIds` |
| `json/order_model` | 0xac0fa8 | `id`, `title`, `hubOrderId`, `deliveryAddress`, `latitude`, `longitude`, `comment`, `comments`, `totalPrice`, `totalPriceFact`, `deliveryPrice`, `totalWeight`, `replacementSumRemain`, `replacementType`, `isCancelable`, `isFirst`, `statusInfo`, `customerInfo`, `paymentInfo`, `timeInfoDisplay`, `deliveryInfo`, `partnerInfo`, `courierStaffInfo`, `pickerStaffInfo`, `returningPickerStaffInfo`, `courierTaxiInfo`, `proInfo`, `itemsList`, `markings`, `warehouses`, `hubInfo`, `printableInfo`, `actions`, `hasLostPackage`, `stateInfo` |
| `json/order_customer_info_model` | 0xacaf20 | `name`, `phone`, `cleanPhone`, `phoneExtension`, `ordersCount`, `ordersList` |
| `json/order_staff_model` | 0xaca538 | `groupId`, `buyerId`, `name`, `phone` |
| `json/order_hub_info_model` | 0xac9b7c | `id`, `name`, `address`, `point`, `hubAreaRadius`, `deliveryConfirmDistance` |
| `json/order_delivery_info_model` | 0xaca63c | `deliveryIntervalName`, `deliveryIntervalType`, `tripNumber`, `pointNumber`, `totalDeliveryPointCount`, `commonDeliveryOrders`, `commonDeliveryOrdersInfo`, `multidrops`, `dontRingDoorbell`, `leaveAtTheDoor` |
| `json/order_point_model` | 0x85ed78 | `lat`, `lon` |
| `json/order_time_info_model` | 0xaca8e4 | `createdTime`, `beginComplectationTimePlan`, `endComplectationTimePlan`, `beginLoadingTimePlan`, `beginDeliveringTimePlan`, `arrivalTimePlan`, `deliveryFrom`, `deliveryTo`, `assembleTimeRemain`, `packagingStartTimeRemain`, `deliveringTimeRemain`, `deliveredTimePlan`, `returnedToHubTimePlan` |
| `json/order_payment_info_model` | 0xacadc8 | `paymentTitle`, `paymentType`, `needToPay`, `promo` |
| `json/order_partner_model` | 0xaca374 | `source`, `partnerId`, `partnerOrderId`, `retailBrand`, `isExternalDelivery` |
| `json/order_pro_model` | 0xac9f50 | `companyName`, `companyInn`, `vetCertificate`, `alcoholAllowed`, `addressEgais`, `addressMercury`, `deliveryContractor`, `userDiscountCard` |
| `json/order_status_info_model` | 0xacb048 | `text`, `alias` |
| `json/order_state_info_model` | 0xac9a50 | `state`, `label` |
| `json/order_item_model` | 0xac013c | `sku`, `barcode`, `barcodes`, `name`, `count`, `countActual`, `countPick`, `countCourier`, `countWaitReturn`, `countReturned`, `countRescan`, `position`, `price`, `priceWeight`, `totalPrice`, `unit`, `portion`, `portionWeight`, `priority`, `replacementType`, `stocks`, `storage`, `hasDiscount`, `missingReasons`, `missingReasonsRescan`, `missingReasonId`, `missingReasonComment`, `missingReasonText`, `missingReasonIdRescan`, `missingReasonCommentRescan`, `missingReasonTextRescan`, `image`, `imageHighArray`, `replacement`, `sampleId`, `isMarking`, `isMarkingOptional`, `markings`, `rescannedMarkings`, `countQuantum`, `countQuantumActual`, `darkstore`, `orderId`, `batches`, `isOsuMarkRequired`, `isOfdValidationFailed`, `isBatchIncorrect`, `isMarkingInGoods`, `stockData`, `isKeyProduct`, `isNeedReassemble`, `isBatchMarking`, `storageTemperature`, `controlType`, `sectionNumber`, `sectionName`, `shield`, `package`, `numberOnScales`, `isNeedRescan`, `shelfLife`, `cartNumber` |
| `json/cell_item_model` | 0xb2bbd4 | `number`, `rackNumber`, `packageCodes`, `extracted`, `found`, `lost`, `isFree`, `packageCount`, `ordersCount` |
| `json/cell_item_package_model` | 0xb2c224 | `count`, `package_codes` |
| `json/package_type_model` | 0xaf01b8 | `type`, `count`, `packages` |
| `json/required_address_scan_model` | 0xac3d4c | `sku`, `type` |
| `json/re_return_model` | 0x11fa0c8 | `id`, `items`, `orderId`, `status`, `comment`, `deliveryTiming`, `courier`, `taxi`, `client`, `hub` |
| `json/redelivery_model` | 0x11fc3b8 | `id`, `items`, `orderId`, `status`, `comment`, `deliveryTiming`, `courier`, `taxi`, `client`, `hub` |
| `json/redelivery_client_model` | 0x11faac8 | `name`, `phone`, `latitude`, `longitude`, `address` |
| `json/redelivery_hub_model` | 0x11facbc | `name`, `latitude`, `longitude`, `address` |
| `json/redelivery_item_model` | 0x11f9e68 | `sku`, `quantity`, `name`, `isFrozen`, `isWeight`, `imageUrl`, `imageHighUrls` |
| `models/app_settings_get/app_settings_get_response_result` | 0xb567ec | `settings` |
| `models/staff_workshift_start/staff_workshift_start_request_params` | 0x8619c0 | `key`, `value` |
| `models/staff_workshift_start/staff_workshift_start_response_result` | 0xe97268 | `workshift`, `step` |
| `models/staff_workshift_update/staff_workshift_update_request_params` | 0x861aec | `transport_number`, `bag_number`, `force` |
| `models/staff_workshift_update/staff_workshift_update_response_result` | 0x10a4f78 | `workshift` |
| `models/courier_tasks_list/courier_tasks_list_request` | 0x85c650 | `category` |
| `models/courier_tasks_list/courier_tasks_list_response` | 0x1179500 | `tasks`, `nextHubInfo` |
| `models/get_courier_task/get_courier_task_request` | 0x85d264 | `taskId` |
| `models/get_courier_task/get_courier_task_response` | 0x11a92b0 | `task` |
| `models/get_courier_task_order/get_courier_task_order_response` | 0xb2c808 | `task` |
| `models/update_courier_task_order_state/update_courier_task_order_state_request` | 0x864390 | `taskId`, `orderId`, `state`, `returnFullOrders` |
| `models/update_courier_task_order_state/update_courier_task_order_state_response` | 0x1168744 | `task` |
| `models/update_courier_task_all_orders_states/update_courier_task_all_orders_states_request` | 0x864238 | `taskId`, `state` |
| `models/update_courier_task_all_orders_states/update_courier_task_all_orders_states_response` | 0x116ad4c | `task` |
| `models/courier_task_order_update/courier_task_order_update_item_model` | 0x85c500 | `sku`, `count` |
| `models/courier_task_order_update/courier_task_order_update_request` | 0x85c3d0 | `taskId`, `orderId`, `item` |
| `models/courier_task_order_update/courier_task_order_update_response` | 0x11bddf4 | `task` |
| `models/courier_task_order_return_all/courier_task_order_return_all_request` | 0x85c2d8 | `taskId`, `orderId` |
| `models/courier_task_order_return_all/courier_task_order_return_all_response` | 0x11bec14 | `task` |
| `models/order_delivery_task_list/order_delivery_task_list_request_params` | 0x85e1d8 | `category`, `shopId`, `filter`, `showRedelivery` |
| `models/order_delivery_task_list/order_delivery_task_list_response_result` | 0x112eed8 | `tasks`, `nextHubInfo` |
| `models/order_get/order_get_response_result` | 0xb11078 | `order` |
| `models/order_update/order_item_request_model` | 0x85eea0 | `sku`, `count`, `barcode`, `is_new`, `sampleId`, `missingReasonId`, `missingReasonComment`, `skipMarking`, `stock_id`, `stock_count`, `storeId` |
| `models/order_update/order_request_model` | 0x85ebbc | `id`, `status`, `items`, `point` |
| `models/order_update/order_update_request_params` | 0x85fbc0 | `order` |
| `models/order_update/order_update_response_result` | 0xb0928c | `order`, `requiredAddressScan` |
| `models/order_return_all/order_return_all_response_result` | 0x113e41c | `order` |
| `models/get_cell/get_cell_request_params` | 0x85cfe0 | `order_ids` |
| `models/get_cell/get_cell_response_result` | 0xb2b5e0 | `orders` |
| `models/packages_get/packages_get_response_result` | 0xb28398 | `orderPackages` |
| `models/packages_get/packages_get_response_result_params` | 0xb28430 | `orderId`, `isPrinted`, `packageTypes` |
| `models/extract_cell_packages/extract_cell_item_model` | 0x85c750 | `number`, `rack_number`, `type`, `count` |
| `models/extract_cell_packages/extract_cell_packages_request_params` | 0x85c8f0 | `order_id`, `cell` |
| `models/extract_package/extract_package_request_params` | 0x85c9e8 | `order_id`, `package_code`, `rack_number`, `number`, `type` |
| `models/found_cell_packages/found_cell_packages_request_params` | 0x85cd08 | `order_id`, `cells` |
| `models/re_return_get/re_return_get_request_params` | 0x860364 | `id` |
| `models/re_return_get/re_return_get_response_result` | 0x11f9fec | `returning` |
| `models/re_return_update_status/re_return_update_request_params` | 0x860454 | `id`, `status` |
| `models/redelivery_get/redelivery_get_response_result` | 0x11fc2dc | `redelivery` |
| `models/redelivery_update_status/redelivery_update_request_params` | 0x860614 | `id`, `status` |
| `models/statistic/statistic_field` | 0x11edb3c | `name`, `value`, `description` |
| `models/statistic/statistic_section` | 0x11ed968 | `section`, `fields` |
| `models/statistic/workshift_list_response_result` | 0x11ee754 | `workshifts` |
| `models/statistic/workshift_statistics` | 0x11ee8c4 | `shiftId`, `windowOpen`, `windowClose` |
| `models/statistic/workshift_statistics_params` | 0x861c34 | `shift_id` |
| `models/statistic/workshift_statistics_response` | 0x11ed7f8 | `sections` |
| `models/statistic/workshifts_params` | 0x861ca0 | `start`, `end` |
| `models/upload_photo/upload_photo_response_result` | 0x11f0f08 | `success` |
| `models/upload_photo/upload_workshift_photo_params` | 0x864680 | `photoType`, `photo` |
| `models/courier_postition_log/courier_position_log_params` | 0x85c1ac | `point`, `speed`, `direction` |

## Прямые вызовы из обработчиков

Пути под `lentochka_service/presentation/`. Слева имя функции и её начало, справа адрес инструкции вызова и цель. Два адреса одной операции могут относиться к разным условиям. Для статусов см. [сценарии](courier.md).

### `screens_courier/multidrop/default/courier_default_multidrop_bloc.dart`

|Обработчик|Вызовы|
|---|---|
| `_onCallToClientButtonPressed` 0x112e088 | 0x112e0f0 `::makeCall` |
| `_onRefreshMultiHub` 0x112e150 | 0x112e26c `CourierOrdersRepository::fetchMultiHubTasks` |
| `_onRefreshDelivering` 0x112fa5c | 0x112fbdc `CourierOrdersRepository::fetchDelivering` |
| `_onOrderCardPressed` 0x112fe88 | 0x112ff84 `AppNavigator::pushNamed` |
| `_onStartDeliveryButtonPressed` 0x112fff0 | 0x11302ec `OrderUseCaseRelease::orderUpdate`<br>0x1130360 `ReturnToHubTimeRepository::deleteReturnToHubTime` |
| `_init` 0x11307e0 | 0x11308ec `CourierB2BDocumentsReminderHelper::showDialogForMultidropIfNeeded` |

### `screens_courier/multidrop/extraction/courier_extraction_multidrop_bloc.dart`

|Обработчик|Вызовы|
|---|---|
| `_onRefreshMultiHub` 0x117b424 | 0x117b540 `CourierOrdersRepository::fetchMultiHubTasks` |
| `_onRefreshDelivering` 0x117b98c | 0x117bb0c `CourierOrdersRepository::fetchDelivering` |
| `_onRefreshReadyForDelivery` 0x117bd80 | 0x117bf00 `CourierOrdersRepository::fetchReadyForDelivery` |
| `_onOrderCardPressed` 0x117c1ac | 0x117c2b0 `AppNavigator::pushNamed`<br>0x117c330 `AppNavigator::pushNamed` |
| `_init` 0x117c384 | 0x117c48c `CourierB2BDocumentsReminderHelper::showDialogForMultidropIfNeeded` |

### `screens_courier/order/courier_order_bloc.dart`

|Обработчик|Вызовы|
|---|---|
| `_onOrderStatusChangedNotificationRecieved` 0x113c200 | 0x113c268 `OrderUseCaseRelease::orderGet` |
| `_itemReturningCountChanged` 0x113caf0 | 0x113cd98 `OrderUseCaseReleaseWithMetrics::orderUpdate` |
| `_onReturningButtonPressed` 0x113d1cc | 0x113d364 `OrderUseCaseReleaseWithMetrics::orderUpdate` |
| `_onFullReturnButtonPressed` 0x113d8ec | 0x113db08 `OrderUseCaseRelease::orderReturnAll`<br>0x113de8c `AppNavigator::pushNamed` |
| `_updateReturnToHubTime` 0x113e034 | 0x113e088 `ReturnToHubTimeRepository::setReturnToHubTime` |
| `_onFinishDeliveryButtonPressed` 0x113e4e0 | 0x113e5a8 `AppNavigator::pushNamed`<br>0x113e6cc `AppNavigator::pushNamed`<br>0x113e8c8 `OrderUseCaseReleaseWithMetrics::orderUpdate`<br>0x113ef08 `AppNavigator::pushNamed` |
| `_onComingFromTheCarButtonPressed` 0x113f194 | 0x113f2bc `AppNavigator::pushNamed`<br>0x113f47c `OrderUseCaseReleaseWithMetrics::orderUpdate`<br>0x113f768 `GeoLocationCheckerImpl::detectFake` |
| `_onStartDeliveryButtonPressed` 0x113fe44 | 0x1140014 `OrderUseCaseReleaseWithMetrics::orderUpdate`<br>0x1140168 `ReturnToHubTimeRepository::deleteReturnToHubTime` |
| `_onPickerPhonePressed` 0x11405a4 | 0x114060c `::makeCall` |
| `_onClientPhonePressed` 0x1140678 | 0x11406c4 `::makeCall` |
| `_onRouteButtonLongPressed` 0x1140720 | 0x11407b8 `::convertCoords`<br>0x11407c4 `::showMapApplicationsSheet` |
| `_onRouteButtonPressed` 0x1140980 | 0x1140a4c `::convertCoords`<br>0x1140a58 `::showYandexNaviOrMapApplicationsSheet` |
| `_onInitCourierOrderBloc` 0x1140dc4 | 0x1140f68 `OrderUseCaseRelease::orderGet`<br>0x1140f90 `AppSettingsService::getRemoteSettings`<br>0x1141178 `CourierB2BDocumentsReminderHelper::showDialogForOrderIfNeeded` |
| `_subscribeToAutoRefreshEvents` 0x11412f8 | 0x1141340 `NotificationEventBus::on` |
| `_onGetPackagesInfo` 0x11414e4 | 0x1141728 `PackagesRepository::getPackages` |

### `screens_courier/orders_listing/multi_hub_orders_tab/multi_hub_orders_tab_bloc.dart`

|Обработчик|Вызовы|
|---|---|
| `_onAddressInfoPressed` 0x1179e04 | 0x1179ec4 `::showYandexNaviOrMapApplicationsSheet` |
| `_onTaskCardTapped` 0x11f7cd8 | 0x11f7f10 `AppNavigator::pushNamed`<br>0x11f7f8c `AppNavigator::pushNamed`<br>0x11f8004 `AppNavigator::pushNamed`<br>0x11f8074 `AppNavigator::pushNamed`<br>0x11f8108 `AppNavigator::pushNamed` |
| `_load` 0x11f8248 | 0x11f833c `CourierOrdersRepository::fetchMultiHubTasks`<br>0x11f837c `::TaskListAnalyticsExtenstion` |
| `_getStatus` 0x11f8868 | 0x11f88e4 `::_extension` |
| `_onInit` 0x11f8b4c | 0x11f8c20 `AppSettingsService::getRemoteSettings` |

### `screens_courier/orders_listing/orders_tab/orders_tab_bloc.dart`

|Обработчик|Вызовы|
|---|---|
| `_onTaskCardTapped` 0x1192760 | 0x119294c `AppNavigator::pushNamed`<br>0x1192a24 `AppNavigator::pushNamed`<br>0x1192a9c `AppNavigator::pushNamed`<br>0x1192b0c `AppNavigator::pushNamed`<br>0x1192b9c `AppNavigator::pushNamed` |
| `_onRefreshDelivering` 0x1192d10 | 0x1192fe4 `CourierOrdersRepository::fetchDelivering`<br>0x1193008 `ReturnToHubTimeRepository::getReturnToHubTime` |
| `_onRefreshReadyForDelivery` 0x1193498 | 0x119376c `CourierOrdersRepository::fetchReadyForDelivery`<br>0x1193790 `ReturnToHubTimeRepository::getReturnToHubTime` |
| `_init` 0x1193c14 | 0x1193dec `::WorkShiftHubInfoEntityExt`<br>0x1193f6c `CourierOrdersRepository::fetchReadyForDelivery`<br>0x1193f80 `CourierOrdersRepository::fetchDelivering`<br>0x11940ac `AppSettingsService::getRemoteSettings`<br>0x11940dc `ReturnToHubTimeRepository::getReturnToHubTime`<br>0x1194300 `::TaskListAnalyticsExtenstion`<br>0x119433c `::TaskListAnalyticsExtenstion` |
| `_subscribeToAutoRefreshEvents` 0x1194534 | 0x1194580 `NotificationEventBus::on`<br>0x11945c0 `NotificationEventBus::on`<br>0x1194600 `NotificationEventBus::on` |

### `screens_courier/return/notice/courier_return_notice_bloc.dart`

|Обработчик|Вызовы|
|---|---|
| `_onPickerPhonePressed` 0x1207558 | 0x12075c0 `::makeCall` |

### `screens_courier/rework/courier_rework_bloc.dart`

|Обработчик|Вызовы|
|---|---|
| `_fetchRework` 0x11f97e8 | 0x11f9830 `ReworkRepository::getRedelivery`<br>0x11f9858 `ReworkRepository::getReturn` |
| `_onFinishReworkButtonPressed` 0x11fcc1c | 0x11fceb8 `ReworkRepository::updateRedeliveryStatus`<br>0x11fd05c `ReworkRepository::updateReturnStatus` |
| `_onComingFromTheCarButtonPressed` 0x11fd644 | 0x11fd798 `ReworkRepository::updateRedeliveryStatus`<br>0x11fd928 `ReworkRepository::updateReturnStatus` |
| `_onStartReworkButtonPressed` 0x11fdca8 | 0x11fddfc `ReworkRepository::updateRedeliveryStatus`<br>0x11fdf8c `ReworkRepository::updateReturnStatus` |
| `_onClientPhonePressed` 0x11fe30c | 0x11fe358 `::makeCall` |
| `_onRouteButtonLongPressed` 0x11fe3c4 | 0x11fe43c `::showMapApplicationsSheet` |
| `_onRouteButtonPressed` 0x11fe498 | 0x11fe510 `::showYandexNaviOrMapApplicationsSheet` |

### `screens_courier_tasks/multidrop/courier_multidrop_bloc.dart`

|Обработчик|Вызовы|
|---|---|
| `_onTakeOrderButtonPressed` 0x11a81b0 | 0x11a8384 `CourierTasksRepository::updateCourierTaskOrderState`<br>0x11a85fc `::CourierCompactOrderModelExtension` |
| `_onCallToClientButtonPressed` 0x11a8c64 | 0x11a8cb0 `::makeCall` |
| `_fetchTask` 0x11a9184 | 0x11a91d4 `CourierTasksRepository::getCourierTask` |
| `_onOrderCardPressed` 0x11a9368 | 0x11a9438 `CourierTasksRouteResolver::pushToExtractOrDelivery` |
| `_onGoToClientButtonPressed` 0x11a9498 | 0x11a9694 `CourierTasksRepository::updateCourierTaskAllOrdersStates`<br>0x11a96b8 `ReturnToHubTimeRepository::deleteReturnToHubTime` |

### `screens_courier_tasks/order/courier_order_bloc.dart`

|Обработчик|Вызовы|
|---|---|
| `_onGetPackagesInfo` 0x11bc23c | 0x11bc4c0 `PackagesRepository::getPackages` |
| `_fetchTask` 0x11bd6d8 | 0x11bd72c `CourierTasksRepository::getCourierTaskOrder` |
| `_itemReturningCountChanged` 0x11bd84c | 0x11bda30 `CourierTasksRepository::courierTaskOrderUpdate` |
| `_onReturningButtonPressed` 0x11bdeb8 | 0x11be078 `CourierTasksRepository::updateCourierTaskOrderState` |
| `_onFullReturnButtonPressed` 0x11be4fc | 0x11be770 `CourierTasksRepository::courierTaskOrderReturnAll`<br>0x11be7b4 `ReturnToHubTimeRepository::setReturnToHubTime`<br>0x11be998 `AppNavigator::pushNamed` |
| `_onFinishDeliveryButtonPressed` 0x11becd8 | 0x11beda0 `AppNavigator::pushNamed`<br>0x11beef8 `AppNavigator::pushNamed`<br>0x11bf144 `CourierTasksRepository::updateCourierTaskOrderState`<br>0x11bf190 `ReturnToHubTimeRepository::setReturnToHubTime`<br>0x11bf5f0 `AppNavigator::pushNamed` |
| `_onArrivedButtonPressed` 0x11bf878 | 0x11bf9c0 `AppNavigator::pushNamed`<br>0x11bfbe8 `CourierTasksRepository::updateCourierTaskOrderState`<br>0x11bfd9c `GeoLocationCheckerImpl::detectFake` |
| `_onGoToClientButtonPressed` 0x11c0090 | 0x11c02e8 `CourierTasksRepository::updateCourierTaskOrderState`<br>0x11c0324 `ReturnToHubTimeRepository::deleteReturnToHubTime` |
| `_onTakeOrderButtonPressed` 0x11c062c | 0x11c0844 `CourierTasksRepository::updateCourierTaskOrderState` |
| `_onPickerPhonePressed` 0x11c0cd0 | 0x11c0d24 `::makeCall` |
| `_onClientPhonePressed` 0x11c0d90 | 0x11c0ddc `::makeCall` |
| `_onRouteButtonLongPressed` 0x11c0e38 | 0x11c0ed8 `::convertCoords`<br>0x11c0ee4 `::showMapApplicationsSheet` |
| `_onRouteButtonPressed` 0x11c103c | 0x11c10dc `::convertCoords`<br>0x11c10e8 `::showYandexNaviOrMapApplicationsSheet` |
| `_onInitCourierOrderBloc` 0x11c122c | 0x11c13f0 `CourierTasksRepository::getCourierTaskOrder`<br>0x11c1460 `AppSettingsService::getRemoteSettings` |
| `_subscribeToAutoRefreshEvents` 0x11c1878 | 0x11c18c0 `NotificationEventBus::on` |

### `screens_courier_tasks/tasks/tasks/default/default_tasks_bloc.dart`

|Обработчик|Вызовы|
|---|---|
| `_onCallToClientButtonPressed` 0x1179748 | 0x11797b0 `::makeCall` |
| `_onTakeOrderButtonPressed` 0x11b8b9c | 0x11b8d70 `CourierTasksRepository::updateCourierTaskOrderState`<br>0x11b8f7c `::CourierCompactOrderModelExtension` |
| `_onTaskCardTapped` 0x11b99d0 | 0x11b9b64 `AppNavigator::pushNamed`<br>0x11b9c00 `AppNavigator::pushNamed`<br>0x11b9c98 `AppNavigator::pushNamed`<br>0x11b9ce0 `CourierTasksRouteResolver::pushToExtractOrDelivery` |
| `_onRefreshDelivering` 0x11b9e18 | 0x11ba0a8 `CourierTasksRepository::getDelivering`<br>0x11ba0cc `ReturnToHubTimeRepository::getReturnToHubTime` |
| `_onRefreshReadyForDelivery` 0x11ba534 | 0x11ba7c4 `CourierTasksRepository::getReadyForDelivery`<br>0x11ba7e8 `ReturnToHubTimeRepository::getReturnToHubTime` |
| `_init` 0x11bac50 | 0x11bae0c `CourierTasksRepository::getReadyForDelivery`<br>0x11bae18 `CourierTasksRepository::getDelivering`<br>0x11baf20 `AppSettingsService::getRemoteSettings`<br>0x11baf4c `ReturnToHubTimeRepository::getReturnToHubTime`<br>0x11bb14c `::CourierTasksAnalytics`<br>0x11bb18c `::CourierTasksAnalytics` |
| `_subscribeToAutoRefreshEvents` 0x11bb360 | 0x11bb3ac `NotificationEventBus::on`<br>0x11bb3ec `NotificationEventBus::on`<br>0x11bb42c `NotificationEventBus::on` |

### `screens_courier_tasks/tasks/tasks/multihub/multihub_tasks_bloc.dart`

|Обработчик|Вызовы|
|---|---|
| `_onTakeOrderButtonPressed` 0x11784d8 | 0x1178670 `CourierTasksRepository::updateCourierTaskOrderState`<br>0x11786ac `::CourierCompactOrderModelExtension` |
| `_load` 0x1178af0 | 0x1178be4 `CourierTasksRepository::getMultiHubTasks`<br>0x1178c5c `::CourierTasksAnalytics` |
| `_getStatus` 0x1179150 | 0x11791dc `::_extension` |
| `_onTaskCardTapped` 0x1179850 | 0x11799a4 `AppNavigator::pushNamed`<br>0x1179a40 `AppNavigator::pushNamed`<br>0x1179ad8 `AppNavigator::pushNamed`<br>0x1179b20 `CourierTasksRouteResolver::pushToExtractOrDelivery` |
| `_onInit` 0x1179f98 | 0x117a06c `AppSettingsService::getRemoteSettings` |

### `screens_cells/extract_from_cell/extract_from_cell_bloc.dart`

|Обработчик|Вызовы|
|---|---|
| `close` 0x9715a8 | 0xb28ee0 `::PackageTypeHelper` |
| `_onInit` 0xb28f5c | 0xb296f8 `CourierB2BDocumentsReminderHelper::showDialogForOrderIfNeeded` |
| `_fetchData` 0xb2aed4 | 0xb2af48 `CourierTasksRepository::getCourierTaskOrder`<br>0xb2afb0 `OrderUseCaseRelease::orderGet`<br>0xb2b008 `PackagesRepository::getCells`<br>0xb2b040 `PackagesRepository::getPackages` |
| `_onViewOrderDetailsPressed` 0x1167de8 | 0x1167eb8 `AppNavigator::pushNamed`<br>0x1167f5c `AppNavigator::pushNamed` |
| `_onExtractionTaskCompletePressed` 0x1167fc8 | 0x11681c8 `CourierTasksRepository::updateCourierTaskOrderState` |
| `_onExtractedReadyOrderButtonPressed` 0x1168808 | 0x1168bd4 `OrderUseCaseReleaseWithMetrics::orderUpdate`<br>0x1168de8 `OrderUseCaseReleaseWithMetrics::orderUpdate`<br>0x11690e8 `ReturnToHubTimeRepository::deleteReturnToHubTime` |
| `_onPackagesFound` 0x1169930 | 0x1169c2c `PackagesRepository::foundCellPackage` |
| `_onCellSelected` 0x116a2d4 | 0x116a624 `CourierTasksRepository::updateCourierTaskAllOrdersStates`<br>0x116a678 `CourierTasksRepository::updateCourierTaskOrderState`<br>0x116a888 `::PackageTypeHelper`<br>0x116a9e0 `AppNavigator::pushNamed`<br>0x116aad4 `AppNavigator::pushNamed` |

### `screens_cells/extract_from_selected_cell/extract_from_selected_cell_bloc.dart`

|Обработчик|Вызовы|
|---|---|
| `_onExtractPackageButtonPressed` 0x12006e0 | 0x120092c `PackagesRepository::foundCellPackage`<br>0x12009dc `PackagesRepository::extractCellPackage`<br>0x1200ca4 `PackagesRepository::extractCellPackage` |

### `screens_cells/extract_from_selected_require_confirm/extract_from_selected_require_confirm_bloc.dart`

|Обработчик|Вызовы|
|---|---|
| `_onConfirmedCell` 0x120ea74 | 0x120ed74 `::PackageTypeHelper` |

### `screens_cells/extract_package_by_code/extract_package_by_code_bloc.dart`

|Обработчик|Вызовы|
|---|---|
| `_onPackageCodeConfirmed` 0x11f2430 | 0x11f2688 `PackagesRepository::extractPackage` |

### `screens_cells/multi_extract_from_cell/multi_extract_from_cell_bloc.dart`

|Обработчик|Вызовы|
|---|---|
| `_onExtractionCompleteSwiped` 0x11ff3d4 | 0x11ff464 `AppNavigator::pushNamed` |
| `_onPackageQrScanned` 0x11ff7d0 | 0x11ffa5c `PackagesRepository::extractPackage` |
| `_onAddPackagePressed` 0x11ffee8 | 0x11ffffc `AppNavigator::pushNamed` |

### `screens/auth/auth_bloc.dart`

|Обработчик|Вызовы|
|---|---|
| `_onLoginButtonPressed` 0x1135a7c | 0x1135b9c `AuthRepository::authTokenGet`<br>0x1135bd0 `WorkShiftUseCase::workShiftStart`<br>0x1135bf4 `AppSettingsService::initialize`<br>0x1135c5c `PostInitializationService::initialize` |
| `_onKisArtErrorLogoutButtonPressed` 0x1136918 | 0x1136a00 `LogoutUseCase::logout` |
| `_onRestorePasswordButtonPressed` 0x1136c44 | 0x1136eb4 `AuthRepository::authPasswordRecovery` |

### `screens/work_shift/work_shift_bloc.dart`

|Обработчик|Вызовы|
|---|---|
| `WorkShiftBloc` 0x117f1b4 | 0x117f6f4 `_PhotoControlUseCaseState::status` |
| `_onStartWorkShiftDefault` 0x117f7cc | 0x117fc10 `WorkShiftUseCase::workShiftStart`<br>0x117fc54 `WorkShiftUseCase::workShiftStart`<br>0x117fc84 `WorkShiftUseCase::workShiftStart`<br>0x117fca8 `ReturnToHubTimeRepository::deleteReturnToHubTime` |
| `_onStartWorkShiftForRDS` 0x1181000 | 0x1181264 `WorkShiftUseCase::workShiftStart` |
| `_onStartWorkShiftForZooPicker` 0x11815dc | 0x1181840 `WorkShiftUseCase::workShiftStart` |
| `_onStartWorkShiftWithPhotoControl` 0x1181bb8 | 0x1181d7c `WorkShiftUseCase::getActualPhotoStateList`<br>0x1181e00 `PhotoControlUseCaseNew::markForRefresh`<br>0x1181e34 `PhotoControlUseCaseNew::markForRefresh`<br>0x1181e68 `PhotoControlUseCaseNew::markForRefresh` |
| `_onSelfieSelectorPressed` 0x1182984 | 0x11829f8 `AppNavigator::pushNamed` |
| `_onBagSelectorPressed` 0x1182a58 | 0x1182cc0 `WorkShiftUseCase::workShiftStart`<br>0x1182f20 `AppNavigator::pushNamed` |
| `_onTransportSelectorPressed` 0x118328c | 0x11833bc `AppNavigator::pushNamed`<br>0x118361c `WorkShiftUseCase::workShiftStart`<br>0x1183898 `WorkShiftUseCase::workShiftStart`<br>0x1183b6c `AppNavigator::pushNamed` |
| `_onTKSelectorPressed` 0x1185f40 | 0x1185ff0 `AppNavigator::pushNamed`<br>0x11861e0 `WorkShiftUseCase::workShiftStart` |
| `_onInitBloc` 0x1186938 | 0x1186b78 `WorkShiftUseCase::workShiftStart`<br>0x1186bd0 `GrpcService::logSnapshot`<br>0x1186be4 `AppSettingsService::getRemoteSettings`<br>0x1186e4c `WorkShiftUseCase::workShiftStep`<br>0x11870f4 `WorkShiftUseCase::workShiftStart` |

### `screens/salary_statistics/salary_statistics_bloc.dart`

|Обработчик|Вызовы|
|---|---|
| `_onSelectPeriodPressed` 0x11ecbb8 | 0x11ecfc4 `StatisticRepositoryRelease::statistics` |
| `_onRefreshStatistic` 0x11edf7c | 0x11ee0bc `::DateTimeExtensions`<br>0x11ee238 `StatisticRepositoryRelease::workShifts`<br>0x11ee3c0 `StatisticRepositoryRelease::statistics` |
| `_onInit` 0x11eeaa8 | 0x11eeb14 `::DateTimeExtensions`<br>0x11eec40 `StatisticRepositoryRelease::workShifts`<br>0x11eedb8 `StatisticRepositoryRelease::statistics` |
