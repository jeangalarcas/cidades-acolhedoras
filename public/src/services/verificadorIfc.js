/**
 * SGA — Verificação de projetos BIM (IFC) — F061: Planalto nº 234 (análise automática de inconformidades) · usado por bimIfc.js
 *
 * Roda igual no navegador e no Node (testes): não depende da tela. Trabalha sobre um "modelo" aberto pelo web-ifc (That Open Company,
 * licença MPL-2.0), por modeloWebIfc(api, idModelo).
 *
 * 1) verificarArquivo(modelo): regras oficiais, cada achado com a fonte; nenhuma regra é do SGA:
 *    • do esquema IFC (ISO 16739): GlobalId único (IfcRoot, regra UR1); no máximo um IfcProject (regra global
 *      IfcSingleProjectInstance); IfcProject com nome no IFC4 e no IFC4X3 (regra HasName); elemento com no máximo uma relação de
 *      contenção (IfcElement.ContainedInStructure, SET [0:1]) — erros;
 *    • do serviço oficial de validação da buildingSMART (repositório buildingSMART/ifc-gherkin-rules, licença MIT, versão de
 *      16/12/2026), com a mesma gravidade de lá — acordos de implementação são erros e práticas do setor são avisos:
 *      PJS003 (GlobalId com 22 caracteres, só 0-9 A-Z a-z _ $, começando por 0, 1, 2 ou 3), SPS005 (todo IfcElement tem exatamente
 *      uma relação entre aninhado, agregado, contido, aderido ou abertura), PJS101 (exatamente um IfcProject), SPS008 (pavimento,
 *      terreno e obra de infraestrutura sem geometria própria) e GRF003 (modelo com edificação traz o sistema de coordenadas);
 *    • duas observações, que são informação do SGA e não regra: elemento sem geometria (não aparece no modelo) e, no IFC2X3,
 *      a falta de recurso do esquema para informar o sistema de coordenadas (IfcProjectedCRS existe a partir do IFC4).
 *    Não é a validação completa do esquema (atributos obrigatórios, regras WHERE): para isso há o serviço oficial da buildingSMART.
 * 2) verificarIds(documentoXml, modelo): requisitos de informação no formato IDS 1.0 da buildingSMART (Information Delivery
 *    Specification), com as seis facetas (entidade, atributo, classificação, propriedade, material e "parte de"), cardinalidades,
 *    restrições (enumeração, padrão, limites e tamanho), tolerância numérica de 1e-6 (relativa e fixa) e conversão das grandezas
 *    para as unidades do SI, como manda a documentação do IDS. Reproduz os 334 casos de teste oficiais do repositório
 *    buildingSMART/IDS (TestCases), que todo verificador de IDS tem de reproduzir. Onde os casos oficiais não falam, vale o manual
 *    do IDS (tabelas de configurações permitidas de cada faceta; propriedades com lista, tabela ou limites: valor único casa com
 *    qualquer valor, faixa vale para todos). Um ponto em que os dois divergem: valor único estritamente entre os limites de uma
 *    propriedade com limites — o caso oficial reprova e a tabela do manual (mais nova) aprova; aqui vale o caso oficial.
 *    IDS mal formado (configuração que o manual não permite, tipo de dado que não existe no esquema do modelo, restrição com base
 *    diferente da que o tipo de dado pede) vira "especificação inválida", uma vez, e não falha de cada elemento. O padrão (pattern)
 *    é aceito em todos os tipos-base, como na tabela do DataTypes.md, mas só casa com valor de texto (o manual não diz como comparar
 *    padrão com número, data ou booleano; o ifctester também só casa com texto).
 *
 * Tabela de tipos de dado (nome, esquemas em que existe e tipo-base XML) e tabela de grandeza → unidade: tiradas da documentação
 * oficial do IDS 1.0 (DataTypes.md e units.md); são fatos do esquema IFC, sem valor de norma ou de lei.
 */
(function (raiz) {
  'use strict';

  /* ── tabelas do IDS 1.0 ──────────────────────────────────────────────── */
  const ESQ = { IFC2X3: 1, IFC4: 2, IFC4X3_ADD2: 4 };
  const BASES = { d: 'double', s: 'string', b: 'boolean', i: 'integer', D: 'date', T: 'dateTime', u: 'duration', t: 'time', '-': null };
  const TIPOS = {};
  ('ABSORBEDDOSEMEASURE:7d ACCELERATIONMEASURE:7d ACTIONREQUESTTYPEENUM:6s ACTIONSOURCETYPEENUM:7s ACTIONTYPEENUM:7s ACTUATORTYPEENUM:7s ' +
    'ADDRESSTYPEENUM:7s AIRTERMINALBOXTYPEENUM:7s AIRTERMINALTYPEENUM:7s AIRTOAIRHEATRECOVERYTYPEENUM:7s ALARMTYPEENUM:7s ALIGNMENTCANTSEGMENTTYPEENUM:4s ' +
    'ALIGNMENTHORIZONTALSEGMENTTYPEENUM:4s ALIGNMENTTYPEENUM:4s ALIGNMENTVERTICALSEGMENTTYPEENUM:4s AMOUNTOFSUBSTANCEMEASURE:7d ANALYSISMODELTYPEENUM:7s ' +
    'ANALYSISTHEORYTYPEENUM:7s ANGULARVELOCITYMEASURE:7d ANNOTATIONTYPEENUM:4s AREADENSITYMEASURE:6d AREAMEASURE:7d ARITHMETICOPERATORENUM:7s ' +
    'ASSEMBLYPLACEENUM:7s AUDIOVISUALAPPLIANCETYPEENUM:6s BEAMTYPEENUM:7s BEARINGTYPEENUM:4s BENCHMARKENUM:7s BINARY:6- BOILERTYPEENUM:7s BOOLEAN:7b ' +
    'BOXALIGNMENT:7s BRIDGEPARTTYPEENUM:4s BRIDGETYPEENUM:4s BUILDINGELEMENTPARTTYPEENUM:6s BUILDINGELEMENTPROXYTYPEENUM:7s BUILDINGSYSTEMTYPEENUM:6s ' +
    'BUILTSYSTEMTYPEENUM:4s BURNERTYPEENUM:6s CABLECARRIERFITTINGTYPEENUM:7s CABLECARRIERSEGMENTTYPEENUM:7s CABLEFITTINGTYPEENUM:6s CABLESEGMENTTYPEENUM:7s ' +
    'CAISSONFOUNDATIONTYPEENUM:4s CARDINALPOINTREFERENCE:6i CHANGEACTIONENUM:7s CHILLERTYPEENUM:7s CHIMNEYTYPEENUM:6s COILTYPEENUM:7s COLUMNTYPEENUM:7s ' +
    'COMMUNICATIONSAPPLIANCETYPEENUM:6s COMPLEXPROPERTYTEMPLATETYPEENUM:6s COMPRESSORTYPEENUM:7s CONDENSERTYPEENUM:7s CONNECTIONTYPEENUM:7s ' +
    'CONSTRAINTENUM:7s CONSTRUCTIONEQUIPMENTRESOURCETYPEENUM:6s CONSTRUCTIONMATERIALRESOURCETYPEENUM:6s CONSTRUCTIONPRODUCTRESOURCETYPEENUM:6s ' +
    'CONTEXTDEPENDENTMEASURE:7d CONTROLLERTYPEENUM:7s CONVEYORSEGMENTTYPEENUM:4s COOLEDBEAMTYPEENUM:7s COOLINGTOWERTYPEENUM:7s COSTITEMTYPEENUM:6s ' +
    'COSTSCHEDULETYPEENUM:7s COUNTMEASURE:7i COURSETYPEENUM:4s COVERINGTYPEENUM:7s CREWRESOURCETYPEENUM:6s CURRENCYENUM:1s CURTAINWALLTYPEENUM:7s ' +
    'CURVATUREMEASURE:7d CURVEINTERPOLATIONENUM:6s DAMPERTYPEENUM:7s DATAORIGINENUM:7s DATE:6D DATETIME:6T DAYINMONTHNUMBER:7i DAYINWEEKNUMBER:6i ' +
    'DAYLIGHTSAVINGHOUR:1i DERIVEDUNITENUM:7s DESCRIPTIVEMEASURE:7s DIMENSIONCOUNT:7i DIRECTIONSENSEENUM:7s DISCRETEACCESSORYTYPEENUM:6s ' +
    'DISTRIBUTIONBOARDTYPEENUM:4s DISTRIBUTIONCHAMBERELEMENTTYPEENUM:7s DISTRIBUTIONPORTTYPEENUM:6s DISTRIBUTIONSYSTEMENUM:6s ' +
    'DOCUMENTCONFIDENTIALITYENUM:7s DOCUMENTSTATUSENUM:7s DOORPANELOPERATIONENUM:7s DOORPANELPOSITIONENUM:7s DOORSTYLECONSTRUCTIONENUM:3s ' +
    'DOORSTYLEOPERATIONENUM:3s DOORTYPEENUM:6s DOORTYPEOPERATIONENUM:6s DOSEEQUIVALENTMEASURE:7d DUCTFITTINGTYPEENUM:7s DUCTSEGMENTTYPEENUM:7s ' +
    'DUCTSILENCERTYPEENUM:7s DURATION:6u DYNAMICVISCOSITYMEASURE:7d EARTHWORKSCUTTYPEENUM:4s EARTHWORKSFILLTYPEENUM:4s ELECTRICAPPLIANCETYPEENUM:7s ' +
    'ELECTRICCAPACITANCEMEASURE:7d ELECTRICCHARGEMEASURE:7d ELECTRICCONDUCTANCEMEASURE:7d ELECTRICCURRENTENUM:1s ELECTRICCURRENTMEASURE:7d ' +
    'ELECTRICDISTRIBUTIONBOARDTYPEENUM:6s ELECTRICDISTRIBUTIONPOINTFUNCTIONENUM:1s ELECTRICFLOWSTORAGEDEVICETYPEENUM:7s ' +
    'ELECTRICFLOWTREATMENTDEVICETYPEENUM:4s ELECTRICGENERATORTYPEENUM:7s ELECTRICHEATERTYPEENUM:1s ELECTRICMOTORTYPEENUM:7s ELECTRICRESISTANCEMEASURE:7d ' +
    'ELECTRICTIMECONTROLTYPEENUM:7s ELECTRICVOLTAGEMEASURE:7d ELEMENTASSEMBLYTYPEENUM:7s ELEMENTCOMPOSITIONENUM:7s ENERGYMEASURE:7d ENERGYSEQUENCEENUM:1s ' +
    'ENGINETYPEENUM:6s ENVIRONMENTALIMPACTCATEGORYENUM:1s EVAPORATIVECOOLERTYPEENUM:7s EVAPORATORTYPEENUM:7s EVENTTRIGGERTYPEENUM:6s EVENTTYPEENUM:6s ' +
    'EXTERNALSPATIALELEMENTTYPEENUM:6s FACILITYPARTCOMMONTYPEENUM:4s FACILITYUSAGEENUM:4s FANTYPEENUM:7s FASTENERTYPEENUM:6s FILTERTYPEENUM:7s ' +
    'FIRESUPPRESSIONTERMINALTYPEENUM:7s FLOWDIRECTIONENUM:7s FLOWINSTRUMENTTYPEENUM:7s FLOWMETERTYPEENUM:7s FONTSTYLE:7s FONTVARIANT:7s FONTWEIGHT:7s ' +
    'FOOTINGTYPEENUM:7s FORCEMEASURE:7d FREQUENCYMEASURE:7d FURNITURETYPEENUM:6s GASTERMINALTYPEENUM:1s GEOGRAPHICELEMENTTYPEENUM:6s ' +
    'GEOMETRICPROJECTIONENUM:7s GEOTECHNICALSTRATUMTYPEENUM:4s GLOBALLYUNIQUEID:7s GLOBALORLOCALENUM:7s GRIDTYPEENUM:6s HEATEXCHANGERTYPEENUM:7s ' +
    'HEATFLUXDENSITYMEASURE:7d HEATINGVALUEMEASURE:7d HOURINDAY:1i HUMIDIFIERTYPEENUM:7s IDENTIFIER:7s ILLUMINANCEMEASURE:7d ' +
    'IMPACTPROTECTIONDEVICETYPEENUM:4s INDUCTANCEMEASURE:7d INTEGER:7i INTEGERCOUNTRATEMEASURE:7i INTERCEPTORTYPEENUM:6s INTERNALOREXTERNALENUM:7s ' +
    'INVENTORYTYPEENUM:7s IONCONCENTRATIONMEASURE:7d ISOTHERMALMOISTURECAPACITYMEASURE:7d JUNCTIONBOXTYPEENUM:7s KERBTYPEENUM:4s ' +
    'KINEMATICVISCOSITYMEASURE:7d LABEL:7s LABORRESOURCETYPEENUM:6s LAMPTYPEENUM:7s LANGUAGEID:6s LAYERSETDIRECTIONENUM:7s LENGTHMEASURE:7d ' +
    'LIGHTDISTRIBUTIONCURVEENUM:7s LIGHTEMISSIONSOURCEENUM:7s LIGHTFIXTURETYPEENUM:7s LINEARFORCEMEASURE:7d LINEARMOMENTMEASURE:7d ' +
    'LINEARSTIFFNESSMEASURE:7d LINEARVELOCITYMEASURE:7d LIQUIDTERMINALTYPEENUM:4s LOADGROUPTYPEENUM:7s LOGICAL:7s LOGICALOPERATORENUM:7s ' +
    'LUMINOUSFLUXMEASURE:7d LUMINOUSINTENSITYDISTRIBUTIONMEASURE:7d LUMINOUSINTENSITYMEASURE:7d MAGNETICFLUXDENSITYMEASURE:7d MAGNETICFLUXMEASURE:7d ' +
    'MARINEFACILITYTYPEENUM:4s MARINEPARTTYPEENUM:4s MASSDENSITYMEASURE:7d MASSFLOWRATEMEASURE:7d MASSMEASURE:7d MASSPERLENGTHMEASURE:7d ' +
    'MECHANICALFASTENERTYPEENUM:6s MEDICALDEVICETYPEENUM:6s MEMBERTYPEENUM:7s MINUTEINHOUR:1i MOBILETELECOMMUNICATIONSAPPLIANCETYPEENUM:4s ' +
    'MODULUSOFELASTICITYMEASURE:7d MODULUSOFLINEARSUBGRADEREACTIONMEASURE:7d MODULUSOFROTATIONALSUBGRADEREACTIONMEASURE:7d ' +
    'MODULUSOFSUBGRADEREACTIONMEASURE:7d MOISTUREDIFFUSIVITYMEASURE:7d MOLECULARWEIGHTMEASURE:7d MOMENTOFINERTIAMEASURE:7d MONETARYMEASURE:7d ' +
    'MONTHINYEARNUMBER:7i MOORINGDEVICETYPEENUM:4s MOTORCONNECTIONTYPEENUM:7s NAVIGATIONELEMENTTYPEENUM:4s NONNEGATIVELENGTHMEASURE:6d ' +
    'NORMALISEDRATIOMEASURE:7d NULLSTYLE:3s NUMERICMEASURE:7d OBJECTIVEENUM:7s OBJECTTYPEENUM:3s OCCUPANTTYPEENUM:7s OPENINGELEMENTTYPEENUM:6s ' +
    'OUTLETTYPEENUM:7s PARAMETERVALUE:7d PAVEMENTTYPEENUM:4s PERFORMANCEHISTORYTYPEENUM:6s PERMEABLECOVERINGOPERATIONENUM:7s PERMITTYPEENUM:6s PHMEASURE:7d ' +
    'PHYSICALORVIRTUALENUM:7s PILECONSTRUCTIONENUM:7s PILETYPEENUM:7s PIPEFITTINGTYPEENUM:7s PIPESEGMENTTYPEENUM:7s PLANARFORCEMEASURE:7d ' +
    'PLANEANGLEMEASURE:7d PLATETYPEENUM:7s POSITIVEINTEGER:6i POSITIVELENGTHMEASURE:7d POSITIVEPLANEANGLEMEASURE:7d POSITIVERATIOMEASURE:7d POWERMEASURE:7d ' +
    'PRESENTABLETEXT:7s PRESSUREMEASURE:7d PROCEDURETYPEENUM:7s PROFILETYPEENUM:7s PROJECTEDORTRUELENGTHENUM:7s PROJECTIONELEMENTTYPEENUM:6s ' +
    'PROJECTORDERRECORDTYPEENUM:1s PROJECTORDERTYPEENUM:7s PROPERTYSETTEMPLATETYPEENUM:6s PROPERTYSOURCEENUM:1s PROTECTIVEDEVICETRIPPINGUNITTYPEENUM:6s ' +
    'PROTECTIVEDEVICETYPEENUM:7s PUMPTYPEENUM:7s RADIOACTIVITYMEASURE:7d RAILINGTYPEENUM:7s RAILTYPEENUM:4s RAILWAYPARTTYPEENUM:4s RAILWAYTYPEENUM:4s ' +
    'RAMPFLIGHTTYPEENUM:7s RAMPTYPEENUM:7s RATIOMEASURE:7d REAL:7d RECURRENCETYPEENUM:6s REFERENTTYPEENUM:6s REFLECTANCEMETHODENUM:7s ' +
    'REINFORCEDSOILTYPEENUM:4s REINFORCINGBARROLEENUM:7s REINFORCINGBARSURFACEENUM:7s REINFORCINGBARTYPEENUM:6s REINFORCINGMESHTYPEENUM:6s ' +
    'RESOURCECONSUMPTIONENUM:1s RIBPLATEDIRECTIONENUM:1s ROADPARTTYPEENUM:4s ROADTYPEENUM:4s ROLEENUM:7s ROOFTYPEENUM:7s ROTATIONALFREQUENCYMEASURE:7d ' +
    'ROTATIONALMASSMEASURE:7d ROTATIONALSTIFFNESSMEASURE:7d SANITARYTERMINALTYPEENUM:7s SECONDINMINUTE:1d SECTIONALAREAINTEGRALMEASURE:7d ' +
    'SECTIONMODULUSMEASURE:7d SECTIONTYPEENUM:7s SENSORTYPEENUM:7s SEQUENCEENUM:7s SERVICELIFEFACTORTYPEENUM:1s SERVICELIFETYPEENUM:1s ' +
    'SHADINGDEVICETYPEENUM:6s SHEARMODULUSMEASURE:7d SIGNALTYPEENUM:4s SIGNTYPEENUM:4s SIMPLEPROPERTYTEMPLATETYPEENUM:6s SLABTYPEENUM:7s ' +
    'SOLARDEVICETYPEENUM:6s SOLIDANGLEMEASURE:7d SOUNDPOWERLEVELMEASURE:6d SOUNDPOWERMEASURE:7d SOUNDPRESSURELEVELMEASURE:6d SOUNDPRESSUREMEASURE:7d ' +
    'SOUNDSCALEENUM:1s SPACEHEATERTYPEENUM:7s SPACETYPEENUM:7s SPATIALZONETYPEENUM:6s SPECIFICHEATCAPACITYMEASURE:7d SPECULAREXPONENT:7d ' +
    'SPECULARROUGHNESS:7d STACKTERMINALTYPEENUM:7s STAIRFLIGHTTYPEENUM:7s STAIRTYPEENUM:7s STATEENUM:7s STRIPPEDOPTIONAL:6b ' +
    'STRUCTURALCURVEACTIVITYTYPEENUM:6s STRUCTURALCURVEMEMBERTYPEENUM:6s STRUCTURALCURVETYPEENUM:1s STRUCTURALSURFACEACTIVITYTYPEENUM:6s ' +
    'STRUCTURALSURFACEMEMBERTYPEENUM:6s STRUCTURALSURFACETYPEENUM:1s SUBCONTRACTRESOURCETYPEENUM:6s SURFACEFEATURETYPEENUM:6s SURFACETEXTUREENUM:1s ' +
    'SWITCHINGDEVICETYPEENUM:7s SYSTEMFURNITUREELEMENTTYPEENUM:6s TANKTYPEENUM:7s TASKDURATIONENUM:6s TASKTYPEENUM:6s TEMPERATUREGRADIENTMEASURE:7d ' +
    'TEMPERATURERATEOFCHANGEMEASURE:6d TENDONANCHORTYPEENUM:6s TENDONCONDUITTYPEENUM:4s TENDONTYPEENUM:7s TEXT:7s TEXTALIGNMENT:7s TEXTDECORATION:7s ' +
    'TEXTFONTNAME:7s TEXTTRANSFORMATION:7s THERMALADMITTANCEMEASURE:7d THERMALCONDUCTIVITYMEASURE:7d THERMALEXPANSIONCOEFFICIENTMEASURE:7d ' +
    'THERMALLOADSOURCEENUM:1s THERMALLOADTYPEENUM:1s THERMALRESISTANCEMEASURE:7d THERMALTRANSMITTANCEMEASURE:7d THERMODYNAMICTEMPERATUREMEASURE:7d TIME:6t ' +
    'TIMEMEASURE:7d TIMESERIESDATATYPEENUM:7s TIMESERIESSCHEDULETYPEENUM:1s TIMESTAMP:7i TORQUEMEASURE:7d TRACKELEMENTTYPEENUM:4s TRANSFORMERTYPEENUM:7s ' +
    'TRANSPORTELEMENTTYPEENUM:7s TUBEBUNDLETYPEENUM:7s UNITARYCONTROLELEMENTTYPEENUM:6s UNITARYEQUIPMENTTYPEENUM:7s UNITENUM:7s URIREFERENCE:6s ' +
    'VALVETYPEENUM:7s VAPORPERMEABILITYMEASURE:7d VEHICLETYPEENUM:4s VIBRATIONDAMPERTYPEENUM:4s VIBRATIONISOLATORTYPEENUM:7s VIRTUALELEMENTTYPEENUM:4s ' +
    'VOIDINGFEATURETYPEENUM:6s VOLUMEMEASURE:7d VOLUMETRICFLOWRATEMEASURE:7d WALLTYPEENUM:7s WARPINGCONSTANTMEASURE:7d WARPINGMOMENTMEASURE:7d ' +
    'WASTETERMINALTYPEENUM:7s WELLKNOWNTEXTLITERAL:4s WINDOWPANELOPERATIONENUM:7s WINDOWPANELPOSITIONENUM:7s WINDOWSTYLECONSTRUCTIONENUM:3s ' +
    'WINDOWSTYLEOPERATIONENUM:3s WINDOWTYPEENUM:6s WINDOWTYPEPARTITIONINGENUM:6s WORKCALENDARTYPEENUM:6s WORKCONTROLTYPEENUM:1s WORKPLANTYPEENUM:6s ' +
    'WORKSCHEDULETYPEENUM:6s YEARNUMBER:1i').split(' ').forEach(t => { const i = t.indexOf(':'), r = t.slice(i + 1); TIPOS['IFC' + t.slice(0, i)] = { esq: Number(r[0]), base: BASES[r.slice(1)] }; });
  const UNIDADE_DA_GRANDEZA = {};
  ('ABSORBEDDOSEMEASURE:ABSORBEDDOSEUNIT AMOUNTOFSUBSTANCEMEASURE:AMOUNTOFSUBSTANCEUNIT AREAMEASURE:AREAUNIT DOSEEQUIVALENTMEASURE:DOSEEQUIVALENTUNIT ' +
    'ELECTRICCAPACITANCEMEASURE:ELECTRICCAPACITANCEUNIT ELECTRICCHARGEMEASURE:ELECTRICCHARGEUNIT ELECTRICCONDUCTANCEMEASURE:ELECTRICCONDUCTANCEUNIT ' +
    'ELECTRICCURRENTMEASURE:ELECTRICCURRENTUNIT ELECTRICRESISTANCEMEASURE:ELECTRICRESISTANCEUNIT ELECTRICVOLTAGEMEASURE:ELECTRICVOLTAGEUNIT ' +
    'ENERGYMEASURE:ENERGYUNIT FORCEMEASURE:FORCEUNIT FREQUENCYMEASURE:FREQUENCYUNIT ILLUMINANCEMEASURE:ILLUMINANCEUNIT INDUCTANCEMEASURE:INDUCTANCEUNIT ' +
    'LENGTHMEASURE:LENGTHUNIT LUMINOUSFLUXMEASURE:LUMINOUSFLUXUNIT LUMINOUSINTENSITYMEASURE:LUMINOUSINTENSITYUNIT ' +
    'MAGNETICFLUXDENSITYMEASURE:MAGNETICFLUXDENSITYUNIT MASSMEASURE:MASSUNIT NONNEGATIVELENGTHMEASURE:LENGTHUNIT PLANEANGLEMEASURE:PLANEANGLEUNIT ' +
    'POSITIVELENGTHMEASURE:LENGTHUNIT POSITIVEPLANEANGLEMEASURE:PLANEANGLEUNIT POWERMEASURE:POWERUNIT PRESSUREMEASURE:PRESSUREUNIT ' +
    'RADIOACTIVITYMEASURE:RADIOACTIVITYUNIT SOLIDANGLEMEASURE:SOLIDANGLEUNIT THERMODYNAMICTEMPERATUREMEASURE:THERMODYNAMICTEMPERATUREUNIT ' +
    'TIMEMEASURE:TIMEUNIT VOLUMEMEASURE:VOLUMEUNIT').split(' ').forEach(t => { const i = t.indexOf(':'); UNIDADE_DA_GRANDEZA['IFC' + t.slice(0, i)] = t.slice(i + 1); });
  const REGEX_BASE = {
    boolean: /^(true|false|0|1)$/,
    date: /^\d{4}-\d{2}-\d{2}(Z|([+-]\d{2}:\d{2}))?$/,
    dateTime: /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|([+-]\d{2}:\d{2}))?$/,
    double: /^([-+]?[0-9]*\.?[0-9]*([eE][-+]?[0-9]+)?|NaN|\+INF|-INF)$/,
    duration: /^[-+]?P(\d+Y)?(\d+M)?(\d+D)?(T(\d+H)?(\d+M)?(\d+S)?)?$/,
    integer: /^[+-]?(\d+)$/,
    string: /^[\s\S]*$/,
    time: /^\d{2}:\d{2}:\d{2}(\.\d+)?(Z|([+-]\d{2}:\d{2}))?$/,
  };
  const PREFIXO = { EXA: 1e18, PETA: 1e15, TERA: 1e12, GIGA: 1e9, MEGA: 1e6, KILO: 1e3, HECTO: 1e2, DECA: 1e1, DECI: 1e-1, CENTI: 1e-2,
    MILLI: 1e-3, MICRO: 1e-6, NANO: 1e-9, PICO: 1e-12, FEMTO: 1e-15, ATTO: 1e-18 };
  const QUANTIDADE = { IFCQUANTITYLENGTH: ['LengthValue', 'IFCLENGTHMEASURE'], IFCQUANTITYAREA: ['AreaValue', 'IFCAREAMEASURE'],
    IFCQUANTITYVOLUME: ['VolumeValue', 'IFCVOLUMEMEASURE'], IFCQUANTITYCOUNT: ['CountValue', 'IFCCOUNTMEASURE'],
    IFCQUANTITYWEIGHT: ['WeightValue', 'IFCMASSMEASURE'], IFCQUANTITYTIME: ['TimeValue', 'IFCTIMEMEASURE'],
    IFCQUANTITYNUMBER: ['NumberValue', 'IFCNUMERICMEASURE'] };
  const EPS = 1e-6;
  const SIMBOLO_SI = { LENGTHUNIT: 'm', AREAUNIT: 'm²', VOLUMEUNIT: 'm³', MASSUNIT: 'kg', TIMEUNIT: 's', PLANEANGLEUNIT: 'rad', SOLIDANGLEUNIT: 'sr',
    THERMODYNAMICTEMPERATUREUNIT: 'K', FORCEUNIT: 'N', PRESSUREUNIT: 'Pa', ENERGYUNIT: 'J', POWERUNIT: 'W', FREQUENCYUNIT: 'Hz', ELECTRICCURRENTUNIT: 'A', ELECTRICVOLTAGEUNIT: 'V' };
  const comUnidade = (texto, tipo) => { const s = SIMBOLO_SI[UNIDADE_DA_GRANDEZA[tipo]]; return s ? texto + ' ' + s : texto; };
  const iguais = (x, v) => Math.abs(x - v) <= (Math.abs(v) * EPS + EPS) * (1 + 1e-9);   // limites incluídos (casos oficiais); a folga só cobre o arredondamento

  /* ── valores do web-ifc ──────────────────────────────────────────────── */
  const ref = v => (v && typeof v === 'object' && v.type === 5 ? v.value : null);
  const refs = v => (Array.isArray(v) ? v.map(ref).filter(x => x != null) : (ref(v) != null ? [ref(v)] : []));
  /** valor de um atributo como { k: nulo | texto | num | int | bool | desconhecido | ref | lista | binario, v, tipo } */
  function prim(v) {
    if (v === null || v === undefined) return { k: 'nulo' };
    if (Array.isArray(v)) return { k: 'lista', itens: v.map(prim) };
    if (typeof v !== 'object') {
      if (typeof v === 'boolean') return { k: 'bool', v };
      if (typeof v === 'number') return { k: Number.isInteger(v) ? 'int' : 'num', v };
      return { k: 'texto', v: String(v) };
    }
    if (v.type === 5) return { k: 'ref', v: v.value };
    let x = v.value;
    if (x === undefined && '_representationValue' in v) x = v._representationValue;
    const tipo = v.name ? String(v.name).toUpperCase() : null, base = tipo && TIPOS[tipo] ? TIPOS[tipo].base : null;
    if (typeof x === 'boolean') return { k: 'bool', v: x, tipo };
    if (v.type === 3) {
      if (x === undefined || x === null || x === 'U' || x === 'UNKNOWN') return { k: 'desconhecido', tipo };
      if (x === 'T' || x === 'TRUE') return { k: 'bool', v: true, tipo };
      if (x === 'F' || x === 'FALSE') return { k: 'bool', v: false, tipo };
      return { k: 'texto', v: String(x), tipo, enumeracao: true };
    }
    if (v.type === 11) return { k: 'binario', tipo };
    if (v.type === 10 || base === 'integer') return { k: 'int', v: Number(x), tipo };
    if (v.type === 4 || base === 'double') return { k: 'num', v: Number(x), tipo };
    if (x === undefined || x === null) return { k: 'nulo', tipo };
    return { k: 'texto', v: String(x), tipo };
  }
  const vazio = p => p.k === 'nulo' || p.k === 'desconhecido' || (p.k === 'texto' && p.v === '') || (p.k === 'lista' && !p.itens.length);
  const baseDoValor = p => (p.k === 'int' ? 'integer' : p.k === 'num' ? 'double' : p.k === 'bool' ? 'boolean' : 'string');
  const mostrar = p => (p == null ? '—' : p.k === 'texto' ? '"' + p.v + '"' : p.k === 'bool' ? (p.v ? 'verdadeiro' : 'falso') : p.k === 'lista' ? '[' + p.itens.map(mostrar).join(', ') + ']'
    : p.k === 'ref' ? 'referência #' + p.v : p.k === 'desconhecido' ? 'desconhecido' : p.k === 'nulo' ? 'vazio' : String(p.v));
  const textoDe = v => { const p = prim(v); return p.k === 'texto' ? p.v : p.k === 'nulo' ? null : p.k === 'num' || p.k === 'int' ? String(p.v) : null; };

  /* ── modelo aberto pelo web-ifc ──────────────────────────────────────── */
  function modeloWebIfc(api, mid) {
    const cache = new Map(), bruto = new Map(), conjuntos = new Map();
    const sch = String(api.GetModelSchema(mid) || '').toUpperCase();
    const M = {
      api, mid, schemaArquivo: sch,
      schema: /^IFC4X3/.test(sch) ? 'IFC4X3_ADD2' : /^IFC2X3/.test(sch) ? 'IFC2X3' : /^IFC4/.test(sch) ? 'IFC4' : sch,
      linha(id) {
        let l = cache.get(id);
        if (l === undefined) { try { l = api.GetLine(mid, id, false) || null; } catch (_) { l = null; } cache.set(id, l); }
        return l;
      },
      bruta(id) {
        let l = bruto.get(id);
        if (l === undefined) { try { l = api.GetRawLineData(mid, id) || null; } catch (_) { l = null; } bruto.set(id, l); }
        return l;
      },
      classe(id) { const l = M.linha(id); if (!l) return null; try { return String(api.GetNameFromTypeCode(l.type)).toUpperCase(); } catch (_) { return null; } },
      de(nome, herda) {
        let code = 0; try { code = api.GetTypeCodeFromName(nome); } catch (_) { code = 0; }
        if (!code) return [];
        let v; try { v = api.GetLineIDsWithType(mid, code, herda !== false); } catch (_) { return []; }
        const a = []; for (let i = 0; i < v.size(); i++) a.push(v.get(i));
        return a;
      },
      eh(id, nome) { let s = conjuntos.get(nome); if (!s) { s = new Set(M.de(nome, true)); conjuntos.set(nome, s); } return s.has(id); },
      todos() { const v = api.GetAllLines(mid), a = []; for (let i = 0; i < v.size(); i++) a.push(v.get(i)); return a; },
      classesPresentes() {
        const a = [];
        try { for (const t of api.GetAllTypesOfModel(mid) || []) a.push({ code: t.typeID, nome: String(t.typeName || api.GetNameFromTypeCode(t.typeID)).toUpperCase() }); } catch (_) {}
        return a;
      },
      idsDaClasse(code) { let v; try { v = api.GetLineIDsWithType(mid, code, false); } catch (_) { return []; } const a = []; for (let i = 0; i < v.size(); i++) a.push(v.get(i)); return a; },
    };
    return M;
  }

  /* ── relações do modelo (montadas uma vez) ───────────────────────────── */
  function relacoes(M) {
    if (M._rel) return M._rel;
    const R = { agregado: new Map(), ninho: new Map(), contido: new Map(), grupos: new Map(), vazado: new Map(), preenche: new Map(), adere: new Map(),
      tipo: new Map(), ocorrencias: new Map(), defs: new Map(), material: new Map(), classif: new Map(), refExt: new Map(), propsMaterial: new Map(), propsPerfil: new Map() };
    const push = (mapa, k, v) => { let a = mapa.get(k); if (!a) mapa.set(k, a = []); a.push(v); };
    const l = id => M.linha(id) || {};
    for (const r of M.de('IFCRELAGGREGATES')) { const x = l(r), pai = ref(x.RelatingObject); for (const f of refs(x.RelatedObjects)) if (!R.agregado.has(f)) R.agregado.set(f, pai); }
    for (const r of M.de('IFCRELNESTS')) { const x = l(r), pai = ref(x.RelatingObject); for (const f of refs(x.RelatedObjects)) if (!R.ninho.has(f)) R.ninho.set(f, pai); }
    for (const r of M.de('IFCRELCONTAINEDINSPATIALSTRUCTURE')) { const x = l(r), pai = ref(x.RelatingStructure); for (const f of refs(x.RelatedElements)) push(R.contido, f, { pai, rel: r }); }
    for (const r of M.de('IFCRELASSIGNSTOGROUP')) { const x = l(r), g = ref(x.RelatingGroup); for (const f of refs(x.RelatedObjects)) push(R.grupos, f, g); }
    for (const r of M.de('IFCRELVOIDSELEMENT')) { const x = l(r), ab = ref(x.RelatedOpeningElement); if (ab != null && !R.vazado.has(ab)) R.vazado.set(ab, ref(x.RelatingBuildingElement)); }
    for (const r of M.de('IFCRELFILLSELEMENT')) { const x = l(r), el = ref(x.RelatedBuildingElement); if (el != null && !R.preenche.has(el)) R.preenche.set(el, ref(x.RelatingOpeningElement)); }
    for (const r of M.de('IFCRELADHERESTOELEMENT')) { const x = l(r), pai = ref(x.RelatingElement); for (const f of refs(x.RelatedSurfaceFeatures)) if (!R.adere.has(f)) R.adere.set(f, pai); }
    for (const r of M.de('IFCRELDEFINESBYTYPE')) { const x = l(r), t = ref(x.RelatingType); for (const f of refs(x.RelatedObjects)) { if (!R.tipo.has(f)) R.tipo.set(f, t); push(R.ocorrencias, t, f); } }
    for (const r of M.de('IFCRELDEFINESBYPROPERTIES')) {
      const x = l(r), d = x.RelatingPropertyDefinition, defs = Array.isArray(d) ? refs(d) : (ref(d) != null ? [ref(d)] : (d && Array.isArray(d.value) ? refs(d.value) : []));
      for (const f of refs(x.RelatedObjects)) for (const k of defs) push(R.defs, f, k);
    }
    for (const r of M.de('IFCRELASSOCIATESMATERIAL')) { const x = l(r), m = ref(x.RelatingMaterial); for (const f of refs(x.RelatedObjects)) if (!R.material.has(f)) R.material.set(f, m); }
    for (const r of M.de('IFCRELASSOCIATESCLASSIFICATION')) { const x = l(r), c = ref(x.RelatingClassification); for (const f of refs(x.RelatedObjects)) push(R.classif, f, c); }
    for (const r of M.de('IFCEXTERNALREFERENCERELATIONSHIP')) { const x = l(r), c = ref(x.RelatingReference); for (const f of refs(x.RelatedResourceObjects)) push(R.refExt, f, c); }
    for (const r of M.de(M.schema === 'IFC2X3' ? 'IFCEXTENDEDMATERIALPROPERTIES' : 'IFCMATERIALPROPERTIES')) { const m = ref(l(r).Material); if (m != null) push(R.propsMaterial, m, r); }
    if (M.schema !== 'IFC2X3') for (const r of M.de('IFCPROFILEPROPERTIES')) { const p = ref(l(r).ProfileDefinition); if (p != null) push(R.propsPerfil, p, r); }
    return (M._rel = R);
  }
  const tipoDe = (M, id) => (M.eh(id, 'IFCTYPEOBJECT') ? id : relacoes(M).tipo.get(id) || null);

  /* ── tipo predefinido ────────────────────────────────────────────────── */
  const attrTxt = (l, k) => (l && k in l ? textoDe(l[k]) : undefined);
  function tipoPredefinido(M, id) {
    const t = tipoDe(M, id);
    if (t != null) {
      const lt = M.linha(t);
      let p = attrTxt(lt, 'PredefinedType');
      if (p === 'USERDEFINED' || !p) { p = attrTxt(lt, 'ElementType'); if (p === undefined) p = attrTxt(lt, 'ProcessType'); }
      if (p && p !== 'NOTDEFINED') return p;
    }
    const l = M.linha(id);
    let p = attrTxt(l, 'PredefinedType');
    if (p === 'USERDEFINED' || !p) p = attrTxt(l, 'ObjectType');
    return p == null ? null : p;
  }
  function ehDefinidoPeloUsuario(M, id) {
    const t = tipoDe(M, id);
    if (t != null) {
      const lt = M.linha(t);
      let p = attrTxt(lt, 'PredefinedType');
      if (p === 'USERDEFINED') return true;
      if (!p) { p = attrTxt(lt, 'ElementType'); if (p === undefined) p = attrTxt(lt, 'ProcessType'); if (p) return true; }
      if (p && p !== 'NOTDEFINED') return false;
    }
    const l = M.linha(id), p = attrTxt(l, 'PredefinedType');
    if (p === 'USERDEFINED') return true;
    if (!p) return !!attrTxt(l, 'ObjectType');
    return false;
  }

  /* ── padrões do XSD (expressões regulares do XML Schema) ─────────────── */
  const cacheRx = new Map();
  function regexXsd(p) {
    if (cacheRx.has(p)) return cacheRx.get(p);
    let out = '', dentro = false, i = 0;
    while (i < p.length) {
      const c = p[i];
      if (c === '\\' && i + 1 < p.length) {
        const n = p[i + 1];
        const mapa = { i: '[_:A-Za-z\\u00C0-\\u02FF\\u0370-\\u1FFF\\u200C-\\uFFFD]', I: '[^_:A-Za-z\\u00C0-\\u02FF\\u0370-\\u1FFF\\u200C-\\uFFFD]',
          c: '[-._:A-Za-z0-9\\u00B7\\u00C0-\\u02FF\\u0300-\\u036F\\u0370-\\u1FFF\\u200C-\\uFFFD]', C: '[^-._:A-Za-z0-9\\u00B7\\u00C0-\\u02FF\\u0300-\\u036F\\u0370-\\u1FFF\\u200C-\\uFFFD]',
          d: '\\p{Nd}', D: '\\P{Nd}', s: '[ \\t\\n\\r]', S: '[^ \\t\\n\\r]', w: '[^\\p{P}\\p{Z}\\p{C}]', W: '[\\p{P}\\p{Z}\\p{C}]' };
        if (mapa[n]) { let m = mapa[n]; if (dentro && m.startsWith('[') ) m = m.startsWith('[^') ? null : m.slice(1, -1); if (m === null) { cacheRx.set(p, null); return null; } out += m; i += 2; continue; }
        out += c + n; i += 2; continue;
      }
      if (dentro) { if (c === ']') dentro = false; out += c; i++; continue; }
      if (c === '[') { dentro = true; out += c; if (p[i + 1] === '^') { out += '^'; i++; } i++; continue; }
      if (c === '^' || c === '$') { out += '\\' + c; i++; continue; }
      out += c; i++;
    }
    let rx = null;
    try { rx = new RegExp('^(?:' + out + ')$', 'u'); } catch (_) { rx = null; }
    cacheRx.set(p, rx);
    return rx;
  }

  /* ── valores do IDS (simpleValue ou xs:restriction) ──────────────────── */
  const filhos = (el, nome) => { const a = []; if (!el) return a; for (let n = el.firstChild; n; n = n.nextSibling) if (n.nodeType === 1 && (!nome || n.localName === nome)) a.push(n); return a; };
  const filho = (el, nome) => filhos(el, nome)[0] || null;
  const texto = el => (el ? String(el.textContent == null ? '' : el.textContent) : '');
  function lerValor(el) {
    if (!el) return null;
    const s = filho(el, 'simpleValue');
    if (s) return { s: texto(s) };
    const r = filho(el, 'restriction');
    if (!r) return { invalido: 'valor sem simpleValue nem xs:restriction' };
    const o = { base: String(r.getAttribute('base') || 'xs:string').replace(/^.*:/, ''), enumeration: [], pattern: [] };
    for (const f of filhos(r)) {
      const v = f.getAttribute('value'), n = f.localName;
      if (n === 'enumeration' || n === 'pattern') o[n].push(v == null ? '' : v);
      else if (['length', 'minLength', 'maxLength', 'minInclusive', 'maxInclusive', 'minExclusive', 'maxExclusive'].includes(n)) o[n] = v;
    }
    return { r: o };
  }
  const descreverValor = V => {
    if (!V) return '';
    if (V.s !== undefined) return '"' + V.s + '"';
    if (!V.r) return '(inválido)';
    const r = V.r, p = [];
    if (r.enumeration.length) p.push('um de [' + r.enumeration.map(x => '"' + x + '"').join(', ') + ']');
    if (r.pattern.length) p.push('no padrão ' + r.pattern.map(x => '/' + x + '/').join(' ou '));
    if (r.minInclusive != null) p.push('≥ ' + r.minInclusive); if (r.minExclusive != null) p.push('> ' + r.minExclusive);
    if (r.maxInclusive != null) p.push('≤ ' + r.maxInclusive); if (r.maxExclusive != null) p.push('< ' + r.maxExclusive);
    if (r.length != null) p.push('com ' + r.length + ' caracteres'); if (r.minLength != null) p.push('com pelo menos ' + r.minLength + ' caracteres');
    if (r.maxLength != null) p.push('com até ' + r.maxLength + ' caracteres');
    return p.join(' e ') || '(qualquer)';
  };

  function simplesCasa(s, x) {
    switch (x.k) {
      case 'texto': return x.v === s;
      case 'bool': return s === 'true' || s === '1' ? x.v === true : s === 'false' || s === '0' ? x.v === false : false;
      case 'int': { const n = Number(s); return s.trim() !== '' && Number.isFinite(n) && n === x.v; }
      case 'num': { const n = Number(s); return s.trim() !== '' && Number.isFinite(n) && iguais(x.v, n); }
      default: return false;
    }
  }
  const numDe = x => (x.k === 'num' || x.k === 'int' ? x.v : x.k === 'texto' && x.v.trim() !== '' && Number.isFinite(Number(x.v)) ? Number(x.v) : NaN);
  function restricaoCasa(r, x) {
    if (r.enumeration.length && !r.enumeration.some(e => simplesCasa(e, x))) return false;
    if (r.pattern.length) {
      if (x.k !== 'texto') return false;
      if (!r.pattern.some(p => { const rx = regexXsd(p); return rx ? rx.test(x.v) : false; })) return false;
    }
    if (r.length != null || r.minLength != null || r.maxLength != null) {
      if (x.k !== 'texto') return false;
      const n = [...x.v].length;
      if (r.length != null && n !== Number(r.length)) return false;
      if (r.minLength != null && n < Number(r.minLength)) return false;
      if (r.maxLength != null && n > Number(r.maxLength)) return false;
    }
    if (r.minInclusive != null || r.maxInclusive != null || r.minExclusive != null || r.maxExclusive != null) {
      const n = numDe(x); if (!Number.isFinite(n)) return false;
      if (r.minInclusive != null && !(n >= Number(r.minInclusive))) return false;
      if (r.maxInclusive != null && !(n <= Number(r.maxInclusive))) return false;
      if (r.minExclusive != null && !(n > Number(r.minExclusive))) return false;
      if (r.maxExclusive != null && !(n < Number(r.maxExclusive))) return false;
    }
    return true;
  }
  const valorCasa = (V, x) => (V.s !== undefined ? simplesCasa(V.s, x) : V.r ? restricaoCasa(V.r, x) : false);
  const nomeCasa = (V, nome) => (nome == null ? false : valorCasa(V, { k: 'texto', v: String(nome) }));
  /** o valor escrito no IDS tem o formato do tipo-base (guia do implementador do IDS)? */
  function valorBemFormado(V, base) {
    if (!V || V.invalido) return false;
    const rx = REGEX_BASE[base] || REGEX_BASE.string;
    if (V.s !== undefined) return rx.test(V.s);
    const r = V.r;
    // o padrão é permitido em todos os tipos-base (DataTypes.md); na comparação só casa com valor de texto, como no ifctester
    if (!r.enumeration.every(e => rx.test(e))) return false;
    for (const k of ['minInclusive', 'maxInclusive', 'minExclusive', 'maxExclusive']) if (r[k] != null && !REGEX_BASE.double.test(r[k])) return false;
    return true;
  }

  /* ── unidades ────────────────────────────────────────────────────────── */
  function unidadesDoProjeto(M) {
    if (M._unid) return M._unid;
    const u = {};
    const proj = M.de('IFCPROJECT')[0];
    const ua = proj != null ? ref((M.linha(proj) || {}).UnitsInContext) : null;
    for (const id of ua != null ? refs((M.linha(ua) || {}).Units) : []) { const t = attrTxt(M.linha(id), 'UnitType'); if (t && !(t in u)) u[t] = id; }
    return (M._unid = u);
  }
  function fatorSI(M, id, prof) {
    if (id == null || (prof || 0) > 20) return null;
    const l = M.linha(id), c = M.classe(id);
    if (!l) return null;
    if (c === 'IFCSIUNIT') {
      const p = PREFIXO[attrTxt(l, 'Prefix')] || 1, n = attrTxt(l, 'Name');
      const ex = n === 'SQUARE_METRE' ? 2 : n === 'CUBIC_METRE' ? 3 : 1;
      let f = Math.pow(p, ex); if (n === 'GRAM') f *= 1e-3;
      return { f, d: n === 'DEGREE_CELSIUS' ? 273.15 : 0 };
    }
    if (c === 'IFCCONVERSIONBASEDUNIT' || c === 'IFCCONVERSIONBASEDUNITWITHOFFSET') {
      const mw = M.linha(ref(l.ConversionFactor)); if (!mw) return null;
      const v = prim(mw.ValueComponent), base = fatorSI(M, ref(mw.UnitComponent), (prof || 0) + 1);
      if (!base || !Number.isFinite(numDe(v))) return null;
      const off = c === 'IFCCONVERSIONBASEDUNITWITHOFFSET' ? Number(prim(l.ConversionOffset).v) || 0 : 0;
      return { f: numDe(v) * base.f, d: off * numDe(v) * base.f + base.d };
    }
    return null;
  }
  /** converte o valor da propriedade (unidade própria ou a do projeto) para o SI */
  function paraSI(M, x, tipoDado, unidadeId) {
    if (!x || (x.k !== 'num' && x.k !== 'int')) return x;
    const ue = UNIDADE_DA_GRANDEZA[tipoDado]; if (!ue) return x;
    const uid = unidadeId != null ? unidadeId : unidadesDoProjeto(M)[ue];
    const f = fatorSI(M, uid); if (!f || (f.f === 1 && !f.d)) return x;
    return { k: 'num', v: x.v * f.f + f.d, tipo: x.tipo };
  }

  /* ── conjuntos de propriedades de um elemento ─────────────────────────── */
  const ATRIBS_RAIZ = new Set(['GlobalId', 'OwnerHistory', 'Name', 'Description', 'expressID', 'type']);
  function propsDoConjunto(M, d) {
    const l = M.linha(d) || {}, c = M.classe(d), o = new Map();
    let lista = null;
    if (M.eh(d, 'IFCPROPERTYSET')) lista = l.HasProperties;
    else if (M.eh(d, 'IFCELEMENTQUANTITY')) lista = l.Quantities;
    else if (c === 'IFCEXTENDEDMATERIALPROPERTIES') lista = l.ExtendedProperties;
    else if (M.eh(d, 'IFCMATERIALPROPERTIES') || M.eh(d, 'IFCPROFILEPROPERTIES')) lista = l.Properties;
    if (lista) { for (const p of refs(lista)) { const n = textoDe((M.linha(p) || {}).Name); if (n != null) o.set(n, { ent: p }); } return o; }
    if (M.eh(d, 'IFCPREDEFINEDPROPERTYSET')) {
      for (const k of Object.keys(l)) { if (ATRIBS_RAIZ.has(k)) continue; const p = prim(l[k]); if (p.k !== 'ref' && !(p.k === 'lista' && p.itens.some(i => i.k === 'ref'))) o.set(k, { pre: p }); }
    }
    return o;
  }
  function conjuntosDe(M, id, herdar) {
    const R = relacoes(M), out = new Map();
    const juntar = d => { const n = textoDe((M.linha(d) || {}).Name); if (n == null) return; const a = out.get(n); const props = propsDoConjunto(M, d);
      if (a) { for (const [k, v] of props) a.props.set(k, v); a.id = d; } else out.set(n, { id: d, props }); };
    if (M.eh(id, 'IFCTYPEOBJECT')) { for (const d of refs((M.linha(id) || {}).HasPropertySets)) juntar(d); return out; }
    if ((M.schema === 'IFC2X3' && M.classe(id) === 'IFCMATERIAL') || (M.schema !== 'IFC2X3' && (M.eh(id, 'IFCMATERIALDEFINITION') || M.eh(id, 'IFCPROFILEDEF')))) {
      for (const d of R.propsMaterial.get(id) || []) juntar(d);
      for (const d of R.propsPerfil.get(id) || []) juntar(d);
      return out;
    }
    if (herdar !== false) { const t = tipoDe(M, id); if (t != null && t !== id) for (const [k, v] of conjuntosDe(M, t, false)) out.set(k, { id: v.id, props: new Map(v.props) }); }
    for (const d of R.defs.get(id) || []) {
      if (M.classe(d) === 'IFCPROPERTYSETDEFINITIONSET') { for (const x of refs((M.linha(d) || {}).value)) juntar(x); continue; }
      juntar(d);
    }
    return out;
  }
  /** valores da propriedade, já no SI, com o tipo de dado; suportado = false para propriedade complexa ou de referência */
  function lerPropriedade(M, p, tipoPedido) {
    if (p.pre) return { suportado: true, tipo: p.pre.tipo, valores: vazio(p.pre) ? [] : [p.pre], simples: true, predefinida: true };
    const l = M.linha(p.ent) || {}, c = M.classe(p.ent);
    const conv = (x, tipo, un) => paraSI(M, x, tipo, un);
    if (c === 'IFCPROPERTYSINGLEVALUE') {
      const x = prim(l.NominalValue); if (vazio(x)) return { suportado: true, tipo: x.tipo, valores: [], simples: true };
      return { suportado: true, tipo: x.tipo, valores: [conv(x, x.tipo, ref(l.Unit))], simples: true };
    }
    if (QUANTIDADE[c]) {
      const [k, tipo] = QUANTIDADE[c], x = prim(l[k]);
      if (vazio(x)) return { suportado: true, tipo, valores: [], simples: true };
      return { suportado: true, tipo, valores: [conv(x, tipo, ref(l.Unit))], simples: true };
    }
    if (c === 'IFCPROPERTYENUMERATEDVALUE' || c === 'IFCPROPERTYLISTVALUE') {
      const lp = prim(c === 'IFCPROPERTYENUMERATEDVALUE' ? l.EnumerationValues : l.ListValues);
      const it = lp.k === 'lista' ? lp.itens.filter(i => !vazio(i)) : [];
      if (!it.length) return { suportado: true, tipo: null, valores: [], lista: true };
      const tipo = it[0].tipo, un = c === 'IFCPROPERTYLISTVALUE' ? ref(l.Unit) : null;
      return { suportado: true, tipo, valores: it.map(x => conv(x, tipo, un)), lista: true };
    }
    if (c === 'IFCPROPERTYBOUNDEDVALUE') {
      let tipo = null; const vs = [];
      for (const k of ['UpperBoundValue', 'LowerBoundValue', 'SetPointValue']) { if (!(k in l)) continue; const x = prim(l[k]); if (!vazio(x)) { tipo = x.tipo; vs.push(x); } }
      const tem = k => k in l && !vazio(prim(l[k]));
      return { suportado: true, tipo, valores: vs.map(x => conv(x, tipo, ref(l.Unit))), lista: true, limites: true, doisLimites: tem('UpperBoundValue') && tem('LowerBoundValue') };
    }
    if (c === 'IFCPROPERTYTABLEVALUE') {
      const vs = []; let tipo = null;
      for (const [k, ku] of [['DefiningValues', 'DefiningUnit'], ['DefinedValues', 'DefinedUnit']]) {
        const lp = prim(l[k]); const it = lp.k === 'lista' ? lp.itens.filter(i => !vazio(i)) : [];
        if (!it.length) continue;
        tipo = it[0].tipo;
        if (tipoPedido && tipo && tipo.toUpperCase() === tipoPedido) vs.push(...it.map(x => conv(x, tipo, ref(l[ku]))));
      }
      return { suportado: true, tipo: vs.length ? tipoPedido : tipo, valores: vs, lista: true, tabela: true };
    }
    return { suportado: false, tipo: null, valores: [] };
  }

  /* ── classificação e material ────────────────────────────────────────── */
  function sistemaDe(M, r, prof) {
    if (r == null || (prof || 0) > 50) return null;
    if (M.classe(r) === 'IFCCLASSIFICATION') return r;
    return sistemaDe(M, ref((M.linha(r) || {}).ReferencedSource), (prof || 0) + 1);
  }
  function referenciasDe(M, id) {
    const R = relacoes(M);
    if (!M.eh(id, 'IFCROOT')) return new Set(R.refExt.get(id) || []);
    let herd = new Set();
    if (M.eh(id, 'IFCOBJECT')) { const t = tipoDe(M, id); if (t != null && t !== id) herd = referenciasDe(M, t); }
    const occ = new Set(R.classif.get(id) || []);
    if (!herd.size) return occ;
    const porSis = new Map();
    for (const r of herd) { const s = sistemaDe(M, r); let a = porSis.get(s); if (!a) porSis.set(s, a = []); a.push(r); }
    const porSisOcc = new Map();
    for (const r of occ) { const s = sistemaDe(M, r); let a = porSisOcc.get(s); if (!a) porSisOcc.set(s, a = []); a.push(r); }
    for (const [s, a] of porSisOcc) porSis.set(s, a);
    const out = new Set(); for (const a of porSis.values()) for (const r of a) out.add(r);
    return out;
  }
  function materialDe(M, id) {
    const R = relacoes(M), m = R.material.get(id);
    const pular = x => { const c = M.classe(x), l = M.linha(x) || {}; return c === 'IFCMATERIALLAYERSETUSAGE' ? ref(l.ForLayerSet) : c === 'IFCMATERIALPROFILESETUSAGE' ? ref(l.ForProfileSet) : x; };
    if (m != null) return pular(m);
    const t = tipoDe(M, id);
    if (t != null && t !== id && R.material.has(t)) return materialDe(M, t);
    return null;
  }
  function nomesDoMaterial(M, m) {
    const c = M.classe(m), l = M.linha(m) || {}, v = new Set();
    const add = x => { const t = textoDe(x); if (t != null) v.add(t); };
    const mat = x => { const lm = M.linha(x) || {}; add(lm.Name); add(lm.Category); };
    if (c === 'IFCMATERIAL') { add(l.Name); add(l.Category); }
    else if (c === 'IFCMATERIALLIST') for (const x of refs(l.Materials)) mat(x);
    else if (c === 'IFCMATERIALLAYERSET') { add(l.LayerSetName); for (const x of refs(l.MaterialLayers)) { const lx = M.linha(x) || {}; add(lx.Name); add(lx.Category); mat(ref(lx.Material)); } }
    else if (c === 'IFCMATERIALPROFILESET') { add(l.Name); for (const x of refs(l.MaterialProfiles)) { const lx = M.linha(x) || {}; add(lx.Name); add(lx.Category); mat(ref(lx.Material)); } }
    else if (c === 'IFCMATERIALCONSTITUENTSET') { add(l.Name); for (const x of refs(l.MaterialConstituents)) { const lx = M.linha(x) || {}; add(lx.Name); add(lx.Category); mat(ref(lx.Material)); } }
    return v;
  }

  /* ── "parte de" ───────────────────────────────────────────────────────── */
  function agregadoDe(M, id) { return relacoes(M).agregado.get(id); }
  function ninhoDe(M, id) { return relacoes(M).ninho.get(id); }
  function containerDireto(M, id) { const a = relacoes(M).contido.get(id); return a && a.length ? a[0].pai : undefined; }
  function paiDe(M, id) {
    const R = relacoes(M);
    let p = containerDireto(M, id); if (p != null) return p;
    p = agregadoDe(M, id); if (p != null) return p;
    p = ninhoDe(M, id); if (p != null) return p;
    p = R.preenche.get(id); if (p != null) return p;
    p = R.vazado.get(id); if (p != null) return p;
    p = R.adere.get(id); if (p != null) return p;
    const g = R.grupos.get(id); return g && g.length ? g[0] : null;
  }

  /* ── leitura do IDS ──────────────────────────────────────────────────── */
  const FACETAS = ['entity', 'partOf', 'classification', 'attribute', 'property', 'material'];
  function lerFaceta(el, requisito) {
    const tipo = el.localName, f = { tipo, cardinalidade: 'required' };
    if (requisito && tipo !== 'entity') f.cardinalidade = el.getAttribute('cardinality') || 'required';
    f.instrucoes = el.getAttribute('instructions') || null;
    if (tipo === 'entity') { f.name = lerValor(filho(el, 'name')); f.predefinedType = lerValor(filho(el, 'predefinedType')); }
    else if (tipo === 'attribute') { f.name = lerValor(filho(el, 'name')); f.value = lerValor(filho(el, 'value')); }
    else if (tipo === 'property') { f.propertySet = lerValor(filho(el, 'propertySet')); f.baseName = lerValor(filho(el, 'baseName')); f.value = lerValor(filho(el, 'value')); f.dataType = el.getAttribute('dataType') || null; }
    else if (tipo === 'classification') { f.value = lerValor(filho(el, 'value')); f.system = lerValor(filho(el, 'system')); }
    else if (tipo === 'material') { f.value = lerValor(filho(el, 'value')); }
    else if (tipo === 'partOf') { const e = filho(el, 'entity'); f.name = lerValor(filho(e, 'name')); f.predefinedType = lerValor(filho(e, 'predefinedType')); f.relation = el.getAttribute('relation') || null; }
    return f;
  }
  function lerIds(doc) {
    const raizEl = doc && doc.documentElement;
    if (!raizEl || raizEl.localName !== 'ids') throw new Error('o arquivo não é um IDS (o elemento principal tem de ser <ids>)');
    const info = filho(raizEl, 'info'), espEl = filho(raizEl, 'specifications');
    const o = { titulo: texto(filho(info, 'title')) || null, versao: texto(filho(info, 'version')) || null, descricao: texto(filho(info, 'description')) || null,
      autor: texto(filho(info, 'author')) || null, data: texto(filho(info, 'date')) || null, especificacoes: [] };
    for (const s of filhos(espEl, 'specification')) {
      const ap = filho(s, 'applicability'), rq = filho(s, 'requirements');
      const minO = ap && ap.getAttribute('minOccurs') ? ap.getAttribute('minOccurs') : '1';   // padrão do grupo xs:occurs do XML Schema
      const maxO = ap && ap.getAttribute('maxOccurs') ? ap.getAttribute('maxOccurs') : 'unbounded';
      const uso = maxO === '0' ? 'prohibited' : Number(minO) > 0 ? 'required' : 'optional';
      o.especificacoes.push({
        nome: s.getAttribute('name') || 'Sem nome', identificador: s.getAttribute('identifier') || null, descricao: s.getAttribute('description') || null,
        instrucoes: s.getAttribute('instructions') || null, versoes: String(s.getAttribute('ifcVersion') || '').split(/\s+/).filter(Boolean), uso,
        aplicabilidade: filhos(ap).filter(e => FACETAS.includes(e.localName)).map(e => lerFaceta(e, false)),
        requisitos: rq ? filhos(rq).filter(e => FACETAS.includes(e.localName)).map(e => lerFaceta(e, true)) : [],
        temRequisitos: !!rq && filhos(rq).some(e => FACETAS.includes(e.localName)),
      });
    }
    if (!o.especificacoes.length) throw new Error('o IDS não tem nenhuma especificação');
    return o;
  }

  /* ── textos das facetas ──────────────────────────────────────────────── */
  const CARD = { required: '', optional: ' (se houver)', prohibited: ' (proibido)' };
  const igualA = V => (V && V.s !== undefined ? ' igual a ' + descreverValor(V) : ' com valor ' + descreverValor(V));
  function descreverFaceta(f) {
    const v = descreverValor;
    let t;
    if (f.tipo === 'entity') t = 'ser ' + v(f.name) + (f.predefinedType ? ' do tipo predefinido ' + v(f.predefinedType) : '');
    else if (f.tipo === 'attribute') t = 'atributo ' + v(f.name) + (f.value ? igualA(f.value) : ' preenchido');
    else if (f.tipo === 'property') t = 'propriedade ' + v(f.baseName) + ' do conjunto ' + v(f.propertySet) + (f.dataType ? ' (' + f.dataType + ')' : '') + (f.value ? igualA(f.value) : ' preenchida');
    else if (f.tipo === 'classification') t = 'classificação no sistema ' + v(f.system) + (f.value ? ' com o código ' + v(f.value) : '');
    else if (f.tipo === 'material') t = 'material' + (f.value ? ' ' + v(f.value) : ' associado');
    else t = 'fazer parte de ' + v(f.name) + (f.predefinedType ? ' do tipo ' + v(f.predefinedType) : '') + (f.relation ? ' pela relação ' + f.relation : '');
    return t + (CARD[f.cardinalidade] || '');
  }

  /* ── IDS mal formado: configurações que o manual do IDS não permite ──── */
  const RELACOES = ['IFCRELAGGREGATES', 'IFCRELASSIGNSTOGROUP', 'IFCRELCONTAINEDINSPATIALSTRUCTURE', 'IFCRELNESTS', 'IFCRELVOIDSELEMENT IFCRELFILLSELEMENT'];
  function invalidezDaFaceta(M, f, requisito) {
    const ruim = V => V && V.invalido, falta = V => !V || V.invalido;
    const c = f.cardinalidade, nome = { entity: 'entidade', attribute: 'atributo', property: 'propriedade', classification: 'classificação', material: 'material', partOf: '"parte de"' }[f.tipo];
    if (!['required', 'optional', 'prohibited'].includes(c)) return 'a faceta de ' + nome + ' tem cardinalidade desconhecida: ' + c;
    if (f.tipo === 'entity') { if (falta(f.name) || ruim(f.predefinedType)) return 'a faceta de entidade não tem o nome da classe'; return null; }
    if (f.tipo === 'attribute') {
      if (falta(f.name) || ruim(f.value)) return 'a faceta de atributo não tem o nome do atributo';
      if (requisito && c === 'optional' && !f.value) return 'atributo opcional sem valor: o IDS não permite (não há o que exigir)';
      return null;
    }
    if (f.tipo === 'property') {
      if (falta(f.propertySet) || falta(f.baseName) || ruim(f.value)) return 'a faceta de propriedade não tem o conjunto ou o nome da propriedade';
      const d = descreverValor(f.baseName), tp = f.dataType ? String(f.dataType).toUpperCase() : null;
      if (f.value && !tp) return 'a propriedade ' + d + ' pede um valor sem informar o tipo de dado (dataType)';
      if (tp) { const t = TIPOS[tp]; if (!t) return 'a propriedade ' + d + ' pede um tipo de dado que não existe no IFC: ' + f.dataType;
        if (!(t.esq & (ESQ[M.schema] || 7))) return 'a propriedade ' + d + ' pede o tipo de dado ' + tp + ', que não existe no ' + M.schema; }
      // DataTypes.md: cada tipo de dado tem a base exigida da restrição (o IFCBINARY não tem nenhuma)
      if (f.value && f.value.r && f.value.r.base !== TIPOS[tp].base) return 'a restrição do valor da propriedade ' + d + ' tem a base xs:' + f.value.r.base + ', e o tipo de dado ' + tp + (TIPOS[tp].base ? ' pede xs:' + TIPOS[tp].base : ' não aceita restrição');
      if (f.value && !valorBemFormado(f.value, TIPOS[tp].base || 'string')) return 'o valor pedido para a propriedade ' + d + ' não tem o formato de ' + (TIPOS[tp].base || 'string') + ' (' + tp + ')';
      if (requisito && c === 'optional' && !tp && !f.value) return 'propriedade opcional sem tipo de dado nem valor: o IDS não permite (não há o que exigir)';
      if (requisito && c === 'prohibited' && (tp || f.value)) return 'propriedade proibida com tipo de dado ou valor: o IDS não permite (proíbe-se a propriedade inteira)';
      return null;
    }
    if (f.tipo === 'classification') {
      if (falta(f.system) || ruim(f.value)) return 'a faceta de classificação não tem o sistema';
      if (requisito && c === 'optional' && !f.value) return 'classificação opcional sem código: o IDS não permite (não há o que exigir)';
      return null;
    }
    if (f.tipo === 'material') {
      if (ruim(f.value)) return 'a faceta de material tem valor inválido';
      if (requisito && c === 'optional' && !f.value) return 'material opcional sem valor: o IDS não permite (não há o que exigir)';
      return null;
    }
    if (falta(f.name) || ruim(f.predefinedType)) return 'a faceta "parte de" não tem a classe do todo';
    if (c === 'optional') return 'a faceta "parte de" não aceita a cardinalidade opcional';
    if (f.relation && !RELACOES.includes(f.relation)) return 'a faceta "parte de" pede uma relação desconhecida: ' + f.relation;
    return null;
  }

  /* ── avaliação das facetas ───────────────────────────────────────────── */
  const ok = () => ({ ok: true });
  const nao = motivo => ({ ok: false, motivo });
  function proibir(f, r, motivoSim) { return f.cardinalidade === 'prohibited' ? (r.ok ? nao(motivoSim || 'atende a um requisito proibido') : ok()) : r; }

  function facetaEntidade(M, f, id) {
    const cls = M.classe(id);
    let passa = nomeCasa(f.name, cls), motivo = 'a classe é ' + cls;
    if (!passa && M.schema === 'IFC2X3') {
      const t = tipoDe(M, id);
      if (t != null && t !== id) { const d = M.classe(t).replace(/TYPE$/, '').replace(/STYLE$/, ''); passa = nomeCasa(f.name, d); if (!passa) motivo = 'a classe é ' + d; }
    }
    if (passa && f.predefinedType) {
      if (f.predefinedType.s === 'USERDEFINED') { passa = ehDefinidoPeloUsuario(M, id); if (!passa) motivo = 'o tipo predefinido é ' + (tipoPredefinido(M, id) || 'vazio'); }
      else { const pt = tipoPredefinido(M, id); passa = pt != null && nomeCasa(f.predefinedType, pt); if (!passa) motivo = 'o tipo predefinido é ' + (pt == null ? 'vazio' : '"' + pt + '"'); }
    }
    return passa ? ok() : nao(motivo);
  }

  function facetaAtributo(M, f, id) {
    const l = M.linha(id); if (!l) return proibir(f, nao('elemento ilegível'));
    const chaves = Object.keys(l).filter(k => k !== 'expressID' && k !== 'type');
    const nomes = f.name.s !== undefined ? (chaves.includes(f.name.s) ? [f.name.s] : []) : chaves.filter(k => nomeCasa(f.name, k));
    if (!nomes.length) return f.cardinalidade === 'optional' ? ok() : proibir(f, nao('o atributo não existe na classe ' + M.classe(id)));
    const bruta = M.bruta(id), args = bruta && Array.isArray(bruta.arguments) ? bruta.arguments : null;
    const vals = nomes.map(k => ({ k, p: prim(l[k]), bruto: args ? args[chaves.indexOf(k)] : undefined }));
    const cheios = vals.filter(x => !vazio(x.p));
    if (!cheios.length) {
      if (f.cardinalidade === 'optional' && vals.every(x => x.p.k === 'nulo' || x.p.k === 'desconhecido')) return ok();
      return proibir(f, nao('o atributo está vazio'));
    }
    let r = ok();
    if (f.value) {
      for (const x of cheios) {
        const sel = x.bruto && typeof x.bruto === 'object' && !Array.isArray(x.bruto) && x.bruto.typecode != null;
        if (x.p.k === 'ref' || x.p.k === 'lista' || x.p.k === 'binario' || sel) { r = nao('o atributo ' + x.k + ' não tem valor simples (' + mostrar(x.p) + ')'); break; }
        if (!valorBemFormado(f.value, baseDoValor(x.p))) { r = nao('o valor pedido no IDS não tem o formato de ' + baseDoValor(x.p)); break; }
        if (!valorCasa(f.value, x.p)) { r = nao('o atributo ' + x.k + ' vale ' + mostrar(x.p)); break; }
      }
    }
    return proibir(f, r);
  }

  function facetaPropriedade(M, f, id) {
    const tipoPedido = f.dataType ? String(f.dataType).toUpperCase() : null;
    const todos = conjuntosDe(M, id);
    const conj = [...todos.entries()].filter(([n]) => nomeCasa(f.propertySet, n));
    if (!conj.length) return f.cardinalidade === 'optional' ? ok() : proibir(f, nao('não tem o conjunto ' + descreverValor(f.propertySet)));
    let r = ok();
    for (const [nc, c] of conj) {
      const props = [...c.props.entries()].filter(([n]) => nomeCasa(f.baseName, n)).map(([n, p]) => ({ n, l: lerPropriedade(M, p, tipoPedido) }));
      const cheias = props.filter(x => !x.l.suportado || x.l.valores.length || (x.l.tabela && x.l.tipo));
      if (!cheias.length) { if (f.cardinalidade === 'optional') return ok(); r = nao('o conjunto ' + nc + ' não tem a propriedade ' + descreverValor(f.baseName) + ' preenchida'); break; }
      for (const x of cheias) {
        if (!x.l.suportado) { r = nao('a propriedade ' + nc + '.' + x.n + ' é de um tipo que o IDS não confere'); break; }
        if (x.l.tabela && !x.l.valores.length) { r = nao('a tabela ' + nc + '.' + x.n + ' não tem coluna do tipo ' + (tipoPedido || 'pedido')); break; }
        if (tipoPedido && !x.l.predefinida && (!x.l.tipo || x.l.tipo.toUpperCase() !== tipoPedido)) { r = nao('a propriedade ' + nc + '.' + x.n + ' é do tipo ' + (x.l.tipo || 'desconhecido')); break; }
        if (f.value) {
          const vs = x.l.valores;
          // manual do IDS: com vários valores (lista, tabela, enumeração, limites), valor único casa com qualquer um; faixa vale para todos,
          // e a propriedade com limites precisa ter os dois limites dentro da faixa
          const faixa = f.value.r && (f.value.r.minInclusive != null || f.value.r.maxInclusive != null || f.value.r.minExclusive != null || f.value.r.maxExclusive != null);
          const passa = faixa && x.l.lista ? vs.length > 0 && (!x.l.limites || x.l.doisLimites) && vs.every(v => valorCasa(f.value, v)) : vs.some(v => valorCasa(f.value, v));
          if (!passa) { r = nao('a propriedade ' + nc + '.' + x.n + ' vale ' + comUnidade(vs.length === 1 ? mostrar(vs[0]) : '[' + vs.map(mostrar).join(', ') + ']', x.l.tipo)); break; }
        }
      }
      if (!r.ok) break;
    }
    return proibir(f, r);
  }

  function facetaClassificacao(M, f, id) {
    const folhas = referenciasDe(M, id), todas = new Set(folhas);
    for (const r of folhas) { let x = r, n = 0; while (x != null && M.classe(x) !== 'IFCCLASSIFICATION' && n++ < 50) { todas.add(x); x = ref((M.linha(x) || {}).ReferencedSource); } }
    if (!todas.size) return f.cardinalidade === 'optional' ? ok() : proibir(f, nao('não tem classificação'));
    let r = ok();
    if (f.value) {
      const vals = [...todas].map(x => { const l = M.linha(x) || {}; return textoDe('Identification' in l ? l.Identification : l.ItemReference); });
      if (!vals.some(v => v != null && nomeCasa(f.value, v))) r = nao('os códigos são ' + vals.map(v => v == null ? 'vazio' : '"' + v + '"').join(', '));
    }
    if (r.ok) {
      const sis = [...todas].map(x => sistemaDe(M, x)).filter(x => x != null).map(s => textoDe((M.linha(s) || {}).Name));
      if (!sis.some(s => s != null && nomeCasa(f.system, s))) r = nao(sis.length ? 'os sistemas são ' + sis.map(s => '"' + s + '"').join(', ') : 'a classificação não tem sistema');
    }
    return proibir(f, r);
  }

  function facetaMaterial(M, f, id) {
    const m = materialDe(M, id);
    if (m == null) return f.cardinalidade === 'optional' ? ok() : proibir(f, nao('não tem material'));
    let r = ok();
    if (f.value) { const v = nomesDoMaterial(M, m); if (![...v].some(x => nomeCasa(f.value, x))) r = nao('os materiais são ' + ([...v].map(x => '"' + x + '"').join(', ') || 'sem nome')); }
    return proibir(f, r);
  }

  function facetaParteDe(M, f, id) {
    const R = relacoes(M);
    const confere = p => nomeCasa(f.name, M.classe(p)) && (!f.predefinedType || nomeCasa(f.predefinedType, tipoPredefinido(M, p)));
    const subir = (prox, ini) => { const vistos = new Set(); let p = ini, cad = []; while (p != null && !vistos.has(p)) { vistos.add(p); cad.push(M.classe(p)); if (confere(p)) return { ok: true }; p = prox(p); } return { ok: false, cad }; };
    let r;
    const rel = f.relation;
    if (!rel) { const s = subir(p => paiDe(M, p), paiDe(M, id)); r = s.ok ? ok() : nao(s.cad.length ? 'faz parte de ' + s.cad.join(' → ') : 'não faz parte de nenhum elemento'); }
    else if (rel === 'IFCRELAGGREGATES') { const a = agregadoDe(M, id); if (a == null) r = nao('não está agregado a nada'); else { const s = subir(p => agregadoDe(M, p), a); r = s.ok ? ok() : nao('está agregado a ' + s.cad.join(' → ')); } }
    else if (rel === 'IFCRELNESTS') { const a = ninhoDe(M, id); if (a == null) r = nao('não está aninhado a nada'); else { const s = subir(p => ninhoDe(M, p), a); r = s.ok ? ok() : nao('está aninhado a ' + s.cad.join(' → ')); } }
    else if (rel === 'IFCRELASSIGNSTOGROUP') { const g = (R.grupos.get(id) || [])[0]; r = g == null ? nao('não está em nenhum grupo') : confere(g) ? ok() : nao('está no grupo ' + M.classe(g) + (f.predefinedType ? ' do tipo ' + (tipoPredefinido(M, g) || 'vazio') : '')); }
    else if (rel === 'IFCRELCONTAINEDINSPATIALSTRUCTURE') { const c = containerDireto(M, id); r = c == null ? nao('não está contido em nenhuma estrutura espacial') : confere(c) ? ok() : nao('está contido em ' + M.classe(c)); }
    else if (rel === 'IFCRELVOIDSELEMENT IFCRELFILLSELEMENT') {
      let e = null;
      if (M.eh(id, 'IFCOPENINGELEMENT') || M.eh(id, 'IFCFEATUREELEMENTSUBTRACTION')) e = R.vazado.get(id);
      else { const ab = R.preenche.get(id); if (ab != null) e = R.vazado.get(ab); }
      r = e == null ? nao('não tem a relação de abertura') : confere(e) ? ok() : nao('a relação de abertura é com ' + M.classe(e));
    } else r = nao('relação desconhecida');
    return proibir(f, r);
  }

  const AVALIAR = { entity: facetaEntidade, attribute: facetaAtributo, property: facetaPropriedade, classification: facetaClassificacao, material: facetaMaterial, partOf: facetaParteDe };

  /* ── candidatos da aplicabilidade ────────────────────────────────────── */
  function candidatos(M, aplic) {
    const ent = aplic.find(f => f.tipo === 'entity');
    if (ent) {
      const out = new Set();
      for (const c of M.classesPresentes()) if (nomeCasa(ent.name, c.nome)) for (const id of M.idsDaClasse(c.code)) out.add(id);
      if (M.schema === 'IFC2X3') {
        const R = relacoes(M);
        for (const t of M.de('IFCTYPEPRODUCT')) { const d = M.classe(t).replace(/TYPE$/, '').replace(/STYLE$/, ''); if (nomeCasa(ent.name, d)) for (const o of R.ocorrencias.get(t) || []) out.add(o); }
      }
      return [...out];
    }
    const f = aplic[0];
    if (!f) return [];
    if (f.tipo === 'property') return [...new Set([...M.de('IFCOBJECTDEFINITION'), ...(M.schema === 'IFC2X3' ? [] : [...M.de('IFCMATERIALDEFINITION'), ...M.de('IFCPROFILEDEF')])])];
    if (f.tipo === 'classification' || f.tipo === 'material') return M.de('IFCOBJECTDEFINITION');
    return M.todos();
  }

  /* ── verificação de um IDS ───────────────────────────────────────────── */
  function verificarIds(documento, M, opcoes) {
    const ids = documento && documento.especificacoes ? documento : lerIds(documento);
    const lim = (opcoes && opcoes.maxFalhasPorRequisito) || 5000;
    const saida = { titulo: ids.titulo, versao: ids.versao, descricao: ids.descricao, autor: ids.autor, data: ids.data, esquemaModelo: M.schema, especificacoes: [] };
    for (const s of ids.especificacoes) {
      const e = { nome: s.nome, identificador: s.identificador, descricao: s.descricao, instrucoes: s.instrucoes, uso: s.uso, versoes: s.versoes,
        versaoConfere: !s.versoes.length || s.versoes.includes(M.schema), aplicabilidade: s.aplicabilidade.map(descreverFaceta),
        requisitos: s.requisitos.map(f => ({ texto: descreverFaceta(f), cardinalidade: f.cardinalidade, falhas: [], total_falhas: 0 })),
        aplicaveis: [], aprovados: 0, reprovados: 0, status: true, invalida: null };
      if (s.uso === 'prohibited' && s.temRequisitos) e.invalida = 'especificação proibida não pode ter requisitos';
      if (!s.aplicabilidade.length) e.invalida = 'a especificação não diz a que elementos se aplica';
      for (const f of s.aplicabilidade) e.invalida = e.invalida || invalidezDaFaceta(M, f, false);
      for (const f of s.requisitos) e.invalida = e.invalida || invalidezDaFaceta(M, f, true);
      if (e.invalida) { e.status = false; saida.especificacoes.push(e); continue; }       // IDS mal formado: nada é avaliado
      const lista = candidatos(M, s.aplicabilidade);
      const reprov = new Set();
      for (const id of lista) {
        if (!s.aplicabilidade.every(f => AVALIAR[f.tipo](M, f, id).ok)) continue;
        e.aplicaveis.push(id);
        if (s.uso === 'prohibited') continue;
        s.requisitos.forEach((f, i) => {
          const r = AVALIAR[f.tipo](M, f, id);
          if (!r.ok) { reprov.add(id); const q = e.requisitos[i]; q.total_falhas++; if (q.falhas.length < lim) q.falhas.push({ id, motivo: r.motivo }); }
        });
      }
      e.reprovados = reprov.size; e.aprovados = s.uso === 'prohibited' ? 0 : e.aplicaveis.length - reprov.size;
      if (s.uso === 'prohibited') e.status = e.aplicaveis.length === 0;
      else { e.status = e.requisitos.every(q => q.total_falhas === 0); if (s.uso === 'required' && !e.aplicaveis.length) e.status = false; }
      saida.especificacoes.push(e);
    }
    saida.status = saida.especificacoes.every(e => e.status);
    return saida;
  }

  /* ── identificação de um elemento ────────────────────────────────────── */
  function identificar(M, id) {
    const l = M.linha(id) || {};
    return { id, classe: M.classe(id), guid: textoDe(l.GlobalId), nome: textoDe(l.Name) };
  }

  /* ── verificação do arquivo pelas regras oficiais do IFC ─────────────── */
  const BSI = 'serviço de validação da buildingSMART, regra ';
  const FONTE = {
    GUID_DUPLICADO: 'IFC (ISO 16739) — IfcRoot, regra UR1: GlobalId único',
    GUID_FORMATO: 'IFC (ISO 16739) — IfcGloballyUniqueId; ' + BSI + 'PJS003 (acordo de implementação): 22 caracteres do conjunto 0-9 A-Z a-z _ $, o primeiro entre 0 e 3',
    PROJETO_VARIOS: 'IFC (ISO 16739) — regra global IfcSingleProjectInstance: no máximo um IfcProject',
    PROJETO_SEM_NOME: 'IFC4 / IFC4X3 — IfcProject, regra HasName: o projeto tem de ter nome',
    CONTIDO_DUAS_VEZES: 'IFC (ISO 16739) — IfcElement.ContainedInStructure: no máximo uma relação de contenção por elemento',
    FORA_DA_ESTRUTURA: BSI + 'SPS005 (acordo de implementação): todo IfcElement tem exatamente uma relação entre aninhado, agregado, contido, aderido ou abertura',
    VARIAS_RELACOES: BSI + 'SPS005 (acordo de implementação): todo IfcElement tem exatamente uma relação entre aninhado, agregado, contido, aderido ou abertura',
    PROJETO_AUSENTE: BSI + 'PJS101 (prática do setor): exatamente um IfcProject',
    ESPACIAL_COM_GEOMETRIA: BSI + 'SPS008 (prática do setor): pavimento, terreno e obra de infraestrutura não têm geometria própria',
    SEM_GEORREFERENCIA: BSI + 'GRF003 (prática do setor): modelo com edificação ou outra obra informa o sistema de coordenadas',
    SEM_GEOMETRIA: 'informação do SGA (não é regra): IfcProduct.Representation vazio, o elemento não aparece no modelo',
    GEORREF_NAO_CONFERIDA: 'informação do SGA (não é regra): IfcProjectedCRS e IfcMapConversion existem a partir do IFC4',
  };
  const REGRA = {
    GUID_DUPLICADO: 'GlobalId repetido', GUID_FORMATO: 'GlobalId fora do formato', PROJETO_VARIOS: 'mais de um IfcProject no arquivo',
    PROJETO_SEM_NOME: 'IfcProject sem nome', CONTIDO_DUAS_VEZES: 'elemento contido em mais de uma estrutura espacial',
    FORA_DA_ESTRUTURA: 'elemento fora da estrutura espacial', VARIAS_RELACOES: 'elemento com mais de uma relação espacial',
    PROJETO_AUSENTE: 'arquivo sem IfcProject', ESPACIAL_COM_GEOMETRIA: 'elemento da estrutura espacial com geometria própria',
    SEM_GEORREFERENCIA: 'modelo sem sistema de coordenadas', SEM_GEOMETRIA: 'elemento sem representação geométrica',
    GEORREF_NAO_CONFERIDA: 'georreferência não conferida (IFC2X3)',
  };
  const GRAV = { GUID_DUPLICADO: 'erro', GUID_FORMATO: 'erro', PROJETO_VARIOS: 'erro', PROJETO_SEM_NOME: 'erro', CONTIDO_DUAS_VEZES: 'erro', FORA_DA_ESTRUTURA: 'erro', VARIAS_RELACOES: 'erro',
    PROJETO_AUSENTE: 'aviso', ESPACIAL_COM_GEOMETRIA: 'aviso', SEM_GEORREFERENCIA: 'aviso', SEM_GEOMETRIA: 'observacao', GEORREF_NAO_CONFERIDA: 'observacao' };
  const GUID_LETRAS = /^[0-9A-Za-z_$]*$/;
  function verificarArquivo(M) {
    const out = [], R = relacoes(M), x23 = M.schema === 'IFC2X3', x43 = /^IFC4X3/.test(M.schema);
    const add = (codigo, id, detalhe) => out.push(Object.assign({ origem: 'arquivo', codigo, gravidade: GRAV[codigo], regra: REGRA[codigo], fonte: FONTE[codigo], detalhe: detalhe || null },
      id != null ? identificar(M, id) : { id: null, classe: null, guid: null, nome: null }));
    // GlobalId: único (UR1) e no formato (PJS003)
    const porGuid = new Map();
    for (const id of M.de('IFCROOT')) {
      const g = textoDe((M.linha(id) || {}).GlobalId);
      if (g == null) continue;
      const ruim = [], n = [...g].length;
      if (n !== 22) ruim.push('tem ' + n + ' caracteres em vez de 22');
      if (!GUID_LETRAS.test(g)) ruim.push('tem caractere fora do conjunto 0-9 A-Z a-z _ $');
      if (!/^[0-3]/.test(g)) ruim.push('não começa por 0, 1, 2 ou 3');
      if (ruim.length) add('GUID_FORMATO', id, '"' + g + '" ' + ruim.join('; '));
      let a = porGuid.get(g); if (!a) porGuid.set(g, a = []); a.push(id);
    }
    for (const [g, a] of porGuid) if (a.length > 1) for (const id of a) add('GUID_DUPLICADO', id, 'o GlobalId "' + g + '" aparece em ' + a.map(x => '#' + x).join(', '));
    // IfcProject: no máximo um (regra do esquema), exatamente um (PJS101), com nome (IFC4 em diante)
    const proj = M.de('IFCPROJECT');
    if (!proj.length) add('PROJETO_AUSENTE', null);
    if (proj.length > 1) for (const id of proj) add('PROJETO_VARIOS', id, proj.length + ' projetos no arquivo');
    if (!x23) for (const id of proj) { const n = textoDe((M.linha(id) || {}).Name); if (n == null || n === '') add('PROJETO_SEM_NOME', id); }
    // contenção: no máximo uma por elemento (cardinalidade do esquema)
    for (const [id, a] of R.contido) if (a.length > 1) add('CONTIDO_DUAS_VEZES', id, 'contido em ' + a.map(x => M.classe(x.pai) + ' #' + x.pai).join(' e '));
    // SPS005: exatamente uma relação espacial por IfcElement. No IFC2X3 o aninhamento é um tipo de decomposição (um só inverso, Decomposes)
    for (const id of M.de('IFCELEMENT')) {
      const tem = [];
      if (!x23 && R.ninho.has(id)) tem.push('aninhado (IfcRelNests)');
      if (R.agregado.has(id) || (x23 && R.ninho.has(id))) tem.push(x23 ? 'decomposição (IfcRelDecomposes)' : 'agregado (IfcRelAggregates)');
      if (R.contido.has(id)) tem.push('contido (IfcRelContainedInSpatialStructure)');
      if (R.adere.has(id)) tem.push('aderido (IfcRelAdheresToElement)');
      if (R.vazado.has(id)) tem.push('abertura (IfcRelVoidsElement)');
      if (!tem.length) add('FORA_DA_ESTRUTURA', id, 'não está contido, agregado, aninhado, aderido nem é abertura de outro elemento');
      else if (tem.length > 1) add('VARIAS_RELACOES', id, 'tem ' + tem.length + ': ' + tem.join(', '));
      const l = M.linha(id) || {};
      if (!M.eh(id, 'IFCFEATUREELEMENT') && 'Representation' in l && ref(l.Representation) == null) add('SEM_GEOMETRIA', id);
    }
    // SPS008: contêineres espaciais sem geometria própria
    const comGeo = cls => M.de(cls).filter(id => ref((M.linha(id) || {}).Representation) != null);
    for (const cls of ['IFCBUILDINGSTOREY', ...(x23 ? [] : ['IFCSITE']), ...(x43 ? ['IFCBRIDGE', 'IFCMARINEFACILITY', 'IFCRAILWAY', 'IFCROAD'] : [])]) for (const id of comGeo(cls)) add('ESPACIAL_COM_GEOMETRIA', id);
    // GRF003: IFC4 com IfcBuilding pede IfcProjectedCRS; IFC4X3 com IfcFacility pede IfcCoordinateReferenceSystem
    if (x43) { if (M.de('IFCFACILITY').length && !M.de('IFCCOORDINATEREFERENCESYSTEM').length) add('SEM_GEORREFERENCIA', null, 'o arquivo tem IfcFacility (edificação ou outra obra) e não tem IfcCoordinateReferenceSystem'); }
    else if (!x23) { if (M.de('IFCBUILDING').length && !M.de('IFCPROJECTEDCRS').length) add('SEM_GEORREFERENCIA', null, 'o arquivo tem IfcBuilding e não tem IfcProjectedCRS'); }
    else add('GEORREF_NAO_CONFERIDA', null, 'o IFC2X3 não tem entidade para o sistema de coordenadas; a posição do modelo no mapa não pôde ser conferida');
    return out;
  }

  /** inconformidades de um resultado de IDS, uma por elemento e requisito (ou da especificação inteira) */
  function inconformidadesIds(M, res, origem) {
    const out = [], base = { origem: 'ids', arquivo_ids: origem || res.titulo || 'IDS' };
    for (const e of res.especificacoes) {
      const fonte = 'IDS "' + (origem || res.titulo || 'sem título') + '" — especificação "' + e.nome + '"' + (e.identificador ? ' (' + e.identificador + ')' : '');
      const um = (o, id) => out.push(Object.assign({}, base, { gravidade: 'erro', fonte, especificacao: e.nome, instrucoes: e.instrucoes }, o, id != null ? identificar(M, id) : { id: null, classe: null, guid: null, nome: null }));
      if (e.invalida) { um({ codigo: 'IDS_INVALIDO', regra: 'especificação inválida', detalhe: e.invalida }); continue; }
      if (e.uso === 'prohibited') { for (const id of e.aplicaveis) um({ codigo: 'IDS_PROIBIDO', regra: 'elemento proibido: ' + e.aplicabilidade.join(' e '), detalhe: null }, id); continue; }
      if (e.uso === 'required' && !e.aplicaveis.length) um({ codigo: 'IDS_SEM_APLICAVEL', regra: 'nenhum elemento atende à aplicabilidade: ' + e.aplicabilidade.join(' e '), detalhe: 'a especificação é obrigatória' });
      for (const q of e.requisitos) for (const fl of q.falhas) um({ codigo: 'IDS_REQUISITO', regra: q.texto, detalhe: fl.motivo }, fl.id);
    }
    return out;
  }

  const API = { modeloWebIfc, lerIds, verificarIds, verificarArquivo, inconformidadesIds, identificar, relacoes, conjuntosDe, lerPropriedade, materialDe, tipoPredefinido,
    referenciasDe, sistemaDe, paiDe, textoDe, prim, regexXsd, TIPOS, UNIDADE_DA_GRANDEZA, FONTE, REGRA, GRAV };
  raiz.VerificadorIfc = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
})(typeof window !== 'undefined' ? window : globalThis);
