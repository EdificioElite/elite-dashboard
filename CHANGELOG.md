# Changelog

## [1.38.0](https://github.com/EdificioElite/elite-dashboard/compare/v1.37.0...v1.38.0) (2026-12-15)


### Features

* guard de 60 h y reintentos acotados en Datadis ([#302](https://github.com/EdificioElite/elite-dashboard/issues/302)) ([95ee153](https://github.com/EdificioElite/elite-dashboard/commit/95ee153fce8235b26ab0f13d3adc3f9d26ea6940))
* log de ejecuciones de tareas programadas ([#300](https://github.com/EdificioElite/elite-dashboard/issues/300)) ([8dca7d1](https://github.com/EdificioElite/elite-dashboard/commit/8dca7d1d61d55c3b428eb159c4da66f28ccedbe8))
* quita el enlace a documentación del menú de usuario ([#303](https://github.com/EdificioElite/elite-dashboard/issues/303)) ([39b8e8f](https://github.com/EdificioElite/elite-dashboard/commit/39b8e8fa17600045cbe131044d8580cb0ccc0f91))

## [1.37.0](https://github.com/EdificioElite/elite-dashboard/compare/v1.36.0...v1.37.0) (2026-12-15)


### Features

* granularidad horaria adaptativa en Datadis ([#299](https://github.com/EdificioElite/elite-dashboard/issues/299)) ([4b9074b](https://github.com/EdificioElite/elite-dashboard/commit/4b9074b84eefe5e159406c2668edd055cb78335f))


### Bug Fixes

* **web:** quita 24h y Todo de la barra de filtros de Electricidad ([#297](https://github.com/EdificioElite/elite-dashboard/issues/297)) ([1ab9932](https://github.com/EdificioElite/elite-dashboard/commit/1ab9932ed6e1378587d713bacd15ecff85a94588))

## [1.36.0](https://github.com/EdificioElite/elite-dashboard/compare/v1.35.0...v1.36.0) (2026-12-14)


### Features

* **web:** filtros únicos de periodo y línea en Electricidad ([#295](https://github.com/EdificioElite/elite-dashboard/issues/295)) ([e1ff22b](https://github.com/EdificioElite/elite-dashboard/commit/e1ff22be9bbe3b5e8dbc855ce177d5ad2da5f05a))

## [1.35.0](https://github.com/EdificioElite/elite-dashboard/compare/v1.34.0...v1.35.0) (2026-12-14)


### Features

* marca las facturas especiales y las excluye del consumo ([#294](https://github.com/EdificioElite/elite-dashboard/issues/294)) ([33d24d5](https://github.com/EdificioElite/elite-dashboard/commit/33d24d557d3266fd4cc1ce404964bf5dd2ed646e))


### Bug Fixes

* **api:** resuelve línea por contrato y usa la emisión como periodo de cargos puntuales ([#292](https://github.com/EdificioElite/elite-dashboard/issues/292)) ([87baee1](https://github.com/EdificioElite/elite-dashboard/commit/87baee166460149f3d81e75320f364de8430c859))

## [1.34.0](https://github.com/EdificioElite/elite-dashboard/compare/v1.33.1...v1.34.0) (2026-12-14)


### Features

* **web:** filtra las facturas eléctricas por línea ([#290](https://github.com/EdificioElite/elite-dashboard/issues/290)) ([e1046d7](https://github.com/EdificioElite/elite-dashboard/commit/e1046d7b33ed55cb4bd424662106f102833b330e))

## [1.33.1](https://github.com/EdificioElite/elite-dashboard/compare/v1.33.0...v1.33.1) (2026-12-14)


### Bug Fixes

* **api:** respaldo Gemini y periodo con guiones en la importación de Internet ([#288](https://github.com/EdificioElite/elite-dashboard/issues/288)) ([e52edd4](https://github.com/EdificioElite/elite-dashboard/commit/e52edd4ee135075bbc979865741a8608c04176ae))

## [1.33.0](https://github.com/EdificioElite/elite-dashboard/compare/v1.32.1...v1.33.0) (2026-12-14)


### Features

* **api:** importar facturas históricas de Internet desde Drive ([#286](https://github.com/EdificioElite/elite-dashboard/issues/286)) ([46450bf](https://github.com/EdificioElite/elite-dashboard/commit/46450bfc57c1a96cd67bf2a21a76245462e43756))

## [1.32.1](https://github.com/EdificioElite/elite-dashboard/compare/v1.32.0...v1.32.1) (2026-12-14)


### Bug Fixes

* **api:** lee el consumo de la plantilla nueva de Iberdrola y repara facturas antiguas ([#284](https://github.com/EdificioElite/elite-dashboard/issues/284)) ([f137cd6](https://github.com/EdificioElite/elite-dashboard/commit/f137cd69bc73ab25e4bfe2c18d3b6bc1b57e9cfa))

## [1.32.0](https://github.com/EdificioElite/elite-dashboard/compare/v1.31.0...v1.32.0) (2026-12-14)


### Features

* facturas de suministros por email (R-13/R-14) ([#283](https://github.com/EdificioElite/elite-dashboard/issues/283)) ([98fac73](https://github.com/EdificioElite/elite-dashboard/commit/98fac734af64bdb31147dc3b78ccff1239967758))
* **web:** política de privacidad pública en /policy ([#277](https://github.com/EdificioElite/elite-dashboard/issues/277)) ([393dac7](https://github.com/EdificioElite/elite-dashboard/commit/393dac77bd1fdabdc6ecc544a99ffb4699e3c024))


### Bug Fixes

* **web:** política sin scopes de Gmail; correo por IMAP ([#280](https://github.com/EdificioElite/elite-dashboard/issues/280)) ([a70edcd](https://github.com/EdificioElite/elite-dashboard/commit/a70edcd913c29df4f178ff10634f731998868f30))
* **web:** precisión de la política de privacidad ([#279](https://github.com/EdificioElite/elite-dashboard/issues/279)) ([79bfbf2](https://github.com/EdificioElite/elite-dashboard/commit/79bfbf23e0caac26b0093bca3725a922d83de177))

## [1.31.0](https://github.com/EdificioElite/elite-dashboard/compare/v1.30.0...v1.31.0) (2026-12-13)


### Features

* ejecución manual de tareas desde el panel de estado ([#275](https://github.com/EdificioElite/elite-dashboard/issues/275)) ([a6033df](https://github.com/EdificioElite/elite-dashboard/commit/a6033dfc8cb900745e47a5a063c630e423a661f3))

## [1.30.0](https://github.com/EdificioElite/elite-dashboard/compare/v1.29.0...v1.30.0) (2026-12-13)


### Features

* **web:** selector de fechas de electricidad como Aerotermia ([#273](https://github.com/EdificioElite/elite-dashboard/issues/273)) ([eb1bdbd](https://github.com/EdificioElite/elite-dashboard/commit/eb1bdbd7363e769010fa54e0702c4dfe38392944))

## [1.29.0](https://github.com/EdificioElite/elite-dashboard/compare/v1.28.0...v1.29.0) (2026-12-13)


### Features

* Datadis en la API y página de Electricidad (R-07) ([#271](https://github.com/EdificioElite/elite-dashboard/issues/271)) ([0d8bead](https://github.com/EdificioElite/elite-dashboard/commit/0d8beada529c2d402bfc688a17e015c2d6266d35))

## [1.28.0](https://github.com/EdificioElite/elite-dashboard/compare/v1.27.0...v1.28.0) (2026-12-13)


### Features

* **web:** mostrar tareas programadas en el panel de estado ([#269](https://github.com/EdificioElite/elite-dashboard/issues/269)) ([39b3a71](https://github.com/EdificioElite/elite-dashboard/commit/39b3a71c46623cb55f2b19ae3cac8e90a8a2b371))

## [1.27.0](https://github.com/EdificioElite/elite-dashboard/compare/v1.26.0...v1.27.0) (2026-12-13)


### Features

* planificador de tareas en la API (R-05) ([#267](https://github.com/EdificioElite/elite-dashboard/issues/267)) ([d381b63](https://github.com/EdificioElite/elite-dashboard/commit/d381b6310bb98bd0732887267785d5038ef3c091))

## [1.26.0](https://github.com/EdificioElite/elite-dashboard/compare/v1.25.0...v1.26.0) (2026-12-13)


### Features

* auditoría de acciones de admin (R-12) ([#265](https://github.com/EdificioElite/elite-dashboard/issues/265)) ([02ee051](https://github.com/EdificioElite/elite-dashboard/commit/02ee051b661bcdac15111754d773f90aeb0367e6))

## [1.25.0](https://github.com/EdificioElite/elite-dashboard/compare/v1.24.1...v1.25.0) (2026-12-12)


### Features

* **web:** mostrar la hora del contador y colorear el desfase ([#263](https://github.com/EdificioElite/elite-dashboard/issues/263)) ([9509e14](https://github.com/EdificioElite/elite-dashboard/commit/9509e148ccb66ad5bcff2b995a0c48d411bbc36a))

## [1.24.1](https://github.com/EdificioElite/elite-dashboard/compare/v1.24.0...v1.24.1) (2026-12-12)


### Bug Fixes

* comparar el reloj del contador en hora de Madrid ([#261](https://github.com/EdificioElite/elite-dashboard/issues/261)) ([fd1f616](https://github.com/EdificioElite/elite-dashboard/commit/fd1f616e6df1e35902d9f4e0653bf364536e072b))

## [1.24.0](https://github.com/EdificioElite/elite-dashboard/compare/v1.23.0...v1.24.0) (2026-12-12)


### Features

* panel de estado del sistema (R-03) ([#259](https://github.com/EdificioElite/elite-dashboard/issues/259)) ([6dfaa9a](https://github.com/EdificioElite/elite-dashboard/commit/6dfaa9a709c5494c760973568f65045022ff7423))

## [1.23.0](https://github.com/EdificioElite/elite-dashboard/compare/v1.22.0...v1.23.0) (2026-12-12)


### Features

* **acceso:** Documentación en el menú del usuario y fuera el enlace de emergencia ([#252](https://github.com/EdificioElite/elite-dashboard/issues/252)) ([742d337](https://github.com/EdificioElite/elite-dashboard/commit/742d3375fe64f02da6bcf6571349b2dbe12f7a55))
* añade contactos de Rapid Control y Excom ([#253](https://github.com/EdificioElite/elite-dashboard/issues/253)) ([d0ab19c](https://github.com/EdificioElite/elite-dashboard/commit/d0ab19c5f45b04b6908432154c76816c805f9556))
* **docs:** usar la barra del dashboard en la documentación ([#250](https://github.com/EdificioElite/elite-dashboard/issues/250)) ([a64c50b](https://github.com/EdificioElite/elite-dashboard/commit/a64c50b2508cf8beb754085be76a46be9f6f435d))


### Bug Fixes

* **api:** rate limit por IP real tras Cloudflare y NPM ([#258](https://github.com/EdificioElite/elite-dashboard/issues/258)) ([3126f06](https://github.com/EdificioElite/elite-dashboard/commit/3126f06372e1fb9b6d820b22e886d5120c38cd91))

## [1.22.0](https://github.com/EdificioElite/elite-dashboard/compare/v1.21.5...v1.22.0) (2026-12-07)


### Features

* abrir la documentación dentro de la app ([#247](https://github.com/EdificioElite/elite-dashboard/issues/247)) ([d372f20](https://github.com/EdificioElite/elite-dashboard/commit/d372f20079fe922349e0d7364dc92f5dfea1cb03))
* **docs:** abrir la documentación embebida en la app ([#249](https://github.com/EdificioElite/elite-dashboard/issues/249)) ([ec6e4ca](https://github.com/EdificioElite/elite-dashboard/commit/ec6e4ca3d18af4469d88ee37ca6e45a558dc2535))

## [1.21.5](https://github.com/EdificioElite/elite-dashboard/compare/v1.21.4...v1.21.5) (2026-12-05)


### Bug Fixes

* actualizar contacto del administrador de fincas a Daniel Alvarez ([#243](https://github.com/EdificioElite/elite-dashboard/issues/243)) ([da8dfba](https://github.com/EdificioElite/elite-dashboard/commit/da8dfba3b0cadf9bf0a3087078856e5ef4edb095))
* anclar el tooltip de las gráficas debajo del área de dibujo ([#237](https://github.com/EdificioElite/elite-dashboard/issues/237)) ([56f2cab](https://github.com/EdificioElite/elite-dashboard/commit/56f2cabdf11861253fe1c0a3eca0c02054751c40))
* filtrar series ocultas del tooltip personalizado ([#240](https://github.com/EdificioElite/elite-dashboard/issues/240)) ([e8ff995](https://github.com/EdificioElite/elite-dashboard/commit/e8ff995ac69aa05ed39ac4526a7d2a4d0770aafb))
* nombres legibles en el tooltip de las gráficas ([#239](https://github.com/EdificioElite/elite-dashboard/issues/239)) ([4e39203](https://github.com/EdificioElite/elite-dashboard/commit/4e392032c7be57adfb7973551c55078c86efadbe))
* quitar el outline azul de las capas de Recharts al pulsar ([#241](https://github.com/EdificioElite/elite-dashboard/issues/241)) ([8276860](https://github.com/EdificioElite/elite-dashboard/commit/8276860cdaa46e3d8a08bd5b4790937b17fc738c))

## [1.21.4](https://github.com/EdificioElite/elite-dashboard/compare/v1.21.3...v1.21.4) (2026-11-15)


### Bug Fixes

* loguear warning si el heartbeat de Uptime devuelve non-2xx ([#235](https://github.com/EdificioElite/elite-dashboard/issues/235)) ([b532661](https://github.com/EdificioElite/elite-dashboard/commit/b532661f03785fe1da0b1a1b87d0935332342ff0))

## [1.21.3](https://github.com/EdificioElite/elite-dashboard/compare/v1.21.2...v1.21.3) (2026-11-15)


### Bug Fixes

* ignorar ruido de precisión float4 al detectar resets ([#233](https://github.com/EdificioElite/elite-dashboard/issues/233)) ([5ff5294](https://github.com/EdificioElite/elite-dashboard/commit/5ff5294e1b95df5bb86c9382858a750532be961f))

## [1.21.2](https://github.com/EdificioElite/elite-dashboard/compare/v1.21.1...v1.21.2) (2026-11-15)


### Bug Fixes

* comparar resets contra la última lectura fuera de la ventana reenviada ([#231](https://github.com/EdificioElite/elite-dashboard/issues/231)) ([d8da4fe](https://github.com/EdificioElite/elite-dashboard/commit/d8da4fec9a252755adc7555d0e304e3a19627411))

## [1.21.1](https://github.com/EdificioElite/elite-dashboard/compare/v1.21.0...v1.21.1) (2026-11-15)


### Bug Fixes

* corregir falsos positivos en integridad de contadores (serial y resets) ([#229](https://github.com/EdificioElite/elite-dashboard/issues/229)) ([7b1afda](https://github.com/EdificioElite/elite-dashboard/commit/7b1afda40e6cb2f256c5847c390af8e5f36e70cc))

## [1.21.0](https://github.com/EdificioElite/elite-dashboard/compare/v1.20.2...v1.21.0) (2026-11-15)


### Features

* ingesta de contadores en el dashboard ([#192](https://github.com/EdificioElite/elite-dashboard/issues/192)) ([e1feef3](https://github.com/EdificioElite/elite-dashboard/commit/e1feef31eebb0c38ff569b599c23f5abb32c5398))


### Bug Fixes

* **deps:** update dependency googleapis to v185 ([#204](https://github.com/EdificioElite/elite-dashboard/issues/204)) ([0d9ff50](https://github.com/EdificioElite/elite-dashboard/commit/0d9ff50690998f7be41d397adfb84e93a24ef342))
* no actualizar ultima_conexion en login de home-assistant ([#205](https://github.com/EdificioElite/elite-dashboard/issues/205)) ([9dabfec](https://github.com/EdificioElite/elite-dashboard/commit/9dabfec93d7ef0c2b4e84b3775e0bd956ce2b729))

## [1.20.2](https://github.com/EdificioElite/elite-dashboard/compare/v1.20.1...v1.20.2) (2026-10-01)


### Bug Fixes

* **api:** empujar LIMIT al index scan en consumo-actual ([#189](https://github.com/EdificioElite/elite-dashboard/issues/189)) ([6b85190](https://github.com/EdificioElite/elite-dashboard/commit/6b85190f8708540673ebc700ff365c04ea359153))

## [1.20.1](https://github.com/EdificioElite/elite-dashboard/compare/v1.20.0...v1.20.1) (2026-10-01)


### Bug Fixes

* **api:** limitar consumo-actual a las 2 ultimas lecturas ([#187](https://github.com/EdificioElite/elite-dashboard/issues/187)) ([0d776ee](https://github.com/EdificioElite/elite-dashboard/commit/0d776eed796ce42dc99d8b14bc6f859a85ad544c))

## [1.20.0](https://github.com/EdificioElite/elite-dashboard/compare/v1.19.0...v1.20.0) (2026-10-01)


### Features

* métricas por cliente y paneles Grafana ([#185](https://github.com/EdificioElite/elite-dashboard/issues/185)) ([bd9e8a5](https://github.com/EdificioElite/elite-dashboard/commit/bd9e8a58c7251e87b070509e5f3596690e247eec))

## [1.19.0](https://github.com/EdificioElite/elite-dashboard/compare/v1.18.0...v1.19.0) (2026-09-30)


### Features

* añadir contactos (Mapfre, Lizama, Mayns) ([#178](https://github.com/EdificioElite/elite-dashboard/issues/178)) ([fb8d58c](https://github.com/EdificioElite/elite-dashboard/commit/fb8d58c823e5039ef5a6fe0823fc2f0f854b7eb5))
* observabilidad (métricas, logging y dashboard) ([b58781e](https://github.com/EdificioElite/elite-dashboard/commit/b58781e0cc7575b6d03694db271f3fdd64304810))

## [1.18.0](https://github.com/EdificioElite/elite-dashboard/compare/v1.17.2...v1.18.0) (2026-09-29)


### Features

* actualizar contactos (a360, Altatec) y añadir Orona ([#176](https://github.com/EdificioElite/elite-dashboard/issues/176)) ([e269ed2](https://github.com/EdificioElite/elite-dashboard/commit/e269ed23ce4234592d7d5313dfdfb73582a168e5))

## [1.17.2](https://github.com/EdificioElite/elite-dashboard/compare/v1.17.1...v1.17.2) (2026-09-29)


### Bug Fixes

* **deps:** update dependency bcrypt to v6 ([#156](https://github.com/EdificioElite/elite-dashboard/issues/156)) ([35058d8](https://github.com/EdificioElite/elite-dashboard/commit/35058d86f300446231602ad6049d9efe4adb1995))
* **deps:** update dependency dotenv to v18 ([#157](https://github.com/EdificioElite/elite-dashboard/issues/157)) ([0b3ee26](https://github.com/EdificioElite/elite-dashboard/commit/0b3ee261853e36930ccd84cc1b723f3db609ffb9))
* **deps:** update dependency express to v5 ([#159](https://github.com/EdificioElite/elite-dashboard/issues/159)) ([4c17076](https://github.com/EdificioElite/elite-dashboard/commit/4c17076faf2a5d05a17d7ec15febfd4f9453b393))
* **deps:** update dependency googleapis to v182 ([#160](https://github.com/EdificioElite/elite-dashboard/issues/160)) ([5ea6736](https://github.com/EdificioElite/elite-dashboard/commit/5ea67361bb96ed33106312f58aa95b9ddb4b2367))
* **deps:** update dependency nodemailer to v10 ([#169](https://github.com/EdificioElite/elite-dashboard/issues/169)) ([88e6e10](https://github.com/EdificioElite/elite-dashboard/commit/88e6e10bf98abf2995489be1cf03993dfe849fa5))
* **deps:** update dependency nodemailer to v9 [security] ([#124](https://github.com/EdificioElite/elite-dashboard/issues/124)) ([0766656](https://github.com/EdificioElite/elite-dashboard/commit/0766656abbfee4acab452933cb0562362ce9275e))
* **deps:** update dependency pino to v10 ([#161](https://github.com/EdificioElite/elite-dashboard/issues/161)) ([c59f6f7](https://github.com/EdificioElite/elite-dashboard/commit/c59f6f7f544be1a8e4df64433c4d80b9e5d86a79))
* **deps:** update dependency pino-http to v11 ([#162](https://github.com/EdificioElite/elite-dashboard/issues/162)) ([afdeb5d](https://github.com/EdificioElite/elite-dashboard/commit/afdeb5d282ecae0611588163a28abb219adfd865))
* **deps:** update dependency react-router-dom to v7 ([#171](https://github.com/EdificioElite/elite-dashboard/issues/171)) ([337ec19](https://github.com/EdificioElite/elite-dashboard/commit/337ec19370ea32fbe3cc03530dd90a0d39ac4711))
* **deps:** update dependency recharts to v3 ([#163](https://github.com/EdificioElite/elite-dashboard/issues/163)) ([c89ea31](https://github.com/EdificioElite/elite-dashboard/commit/c89ea314dd749389e6ade329a102820fe38326eb))
* unificar separación superior de la card de listado en admin ([#172](https://github.com/EdificioElite/elite-dashboard/issues/172)) ([471d33e](https://github.com/EdificioElite/elite-dashboard/commit/471d33e7478e0ceb87883db8692f36727a01da95))

## [1.17.1](https://github.com/EdificioElite/elite-dashboard/compare/v1.17.0...v1.17.1) (2026-09-28)


### Bug Fixes

* corregir orden de hooks en FacturasTable al vaciarse las facturas ([#117](https://github.com/EdificioElite/elite-dashboard/issues/117)) ([6d10532](https://github.com/EdificioElite/elite-dashboard/commit/6d1053278865c582c51b8c6daf480bc4c4f9683e))

## [1.17.0](https://github.com/EdificioElite/elite-dashboard/compare/v1.16.0...v1.17.0) (2026-09-26)


### Features

* descargar facturas de aerotermia ([#116](https://github.com/EdificioElite/elite-dashboard/issues/116)) ([3638a09](https://github.com/EdificioElite/elite-dashboard/commit/3638a09acec805b354145f6289571f2b1c670275))
* filtrar facturas por fecha de inicio o fin ([#114](https://github.com/EdificioElite/elite-dashboard/issues/114)) ([2e289b3](https://github.com/EdificioElite/elite-dashboard/commit/2e289b37938c1ee33ae924ce58830e0c1417be83))

## [1.16.0](https://github.com/EdificioElite/elite-dashboard/compare/v1.15.1...v1.16.0) (2026-09-03)


### Features

* ordenar tabla de usuarios por piso y por columna ([#111](https://github.com/EdificioElite/elite-dashboard/issues/111)) ([f1a783d](https://github.com/EdificioElite/elite-dashboard/commit/f1a783d1ed7265553c87da31eae229e96a35d39f))

## [1.15.1](https://github.com/EdificioElite/elite-dashboard/compare/v1.15.0...v1.15.1) (2026-08-23)


### Bug Fixes

* fallar duro en producción si falta JWT_SECRET ([#106](https://github.com/EdificioElite/elite-dashboard/issues/106)) ([5509d87](https://github.com/EdificioElite/elite-dashboard/commit/5509d87478a4edbc998760a1939bbc8ec9834479))

## [1.15.0](https://github.com/EdificioElite/elite-dashboard/compare/v1.14.0...v1.15.0) (2026-08-23)


### Features

* mostrar version (release + commit) en la sidebar ([#104](https://github.com/EdificioElite/elite-dashboard/issues/104)) ([f7e6ed7](https://github.com/EdificioElite/elite-dashboard/commit/f7e6ed76f504e43f649d17dcbcefb7f9fc335e32))


### Bug Fixes

* tag de release sin prefijo de componente y reset a 1.14.0 ([#107](https://github.com/EdificioElite/elite-dashboard/issues/107)) ([b5d39c5](https://github.com/EdificioElite/elite-dashboard/commit/b5d39c507062c2bd957737dedc89f4e9164e713a))
