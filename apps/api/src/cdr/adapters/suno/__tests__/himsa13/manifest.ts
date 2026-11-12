import { HIMSA_13_RECORD_IDS, type Himsa13RecordId } from '@quiver/types'

/**
 * Synthetic stand-ins under stable ids. These files are not the licensed HIMSA
 * 1.3 pack. Official module names are only Measure6.4.0, OtometricsMeasure6.4.0,
 * Unity6.4.0, and INNOFORCE ENTstatistics 6.0. HIMSA05–HIMSA31 use placeholder
 * names. The 2026-10-14 format tally is 1×100, 7×200, 11×500, and 10×502, which
 * sums to 29. HIMSA30 and HIMSA31 sit outside that tally.
 *
 * None of these stand-ins is Format500CNTDNT, and none stores CouldNotTest,
 * DidNotTest, or NotMeasurable. The licensed pack is not in this repo, so the
 * other D4 record ids are not invented here. Format500CNTDNT is the inline test
 * of that name.
 */
export type Himsa13UnfixedDefect = 'D1' | 'D2' | 'D3'

export type Himsa13ManifestRecord = {
  id: Himsa13RecordId
  name: string
  format: 100 | 200 | 500 | 502
  /** True for ids past the 29-record tally published on 2026-10-14. */
  outsidePublishedTally: boolean
  xmlFile: string
  binFile: string | null
  /** Otometrics LocalSession: the audiogram is the HIMSA 500 XML inside the .bin. */
  audiogramFromBin: boolean
  /** No stand-in carries a private blob. A later pack record would name the file. */
  privateBlobFile: null
  /** Defects this record's audiogram token showed on the unfixed classifier. */
  unfixedDefects: Himsa13UnfixedDefect[]
}

const LOCAL_SESSION_IDS = new Set<Himsa13RecordId>(['HIMSA01', 'HIMSA02', 'HIMSA03'])
const SHARED_BIN = '1_500_OtometricsMeasure6.4.0.bin'

function formatForNumber(n: number): 100 | 200 | 500 | 502 {
  if (n <= 11) return 500
  if (n === 12) return 100
  if (n <= 19) return 200
  if (n <= 29) return 502
  return 500
}

function unfixedDefectsFor(id: Himsa13RecordId): Himsa13UnfixedDefect[] {
  if (id === 'HIMSA03') return ['D2']
  if (id === 'HIMSA04') return []
  const n = Number(id.slice('HIMSA'.length))
  if (n <= 2 || n % 2 === 1) return ['D1']
  return []
}

export const HIMSA_13_RECORDS: Himsa13ManifestRecord[] = HIMSA_13_RECORD_IDS.map((row) => {
  const n = Number(row.id.slice('HIMSA'.length))
  let binFile: string | null
  if (row.id === 'HIMSA01' || row.id === 'HIMSA02') binFile = SHARED_BIN
  else if (row.id === 'HIMSA04') binFile = null
  else binFile = `${row.id}.bin`
  return {
    id: row.id,
    name: row.name,
    format: formatForNumber(n),
    outsidePublishedTally: n > 29,
    xmlFile: `${row.id}.xml`,
    binFile,
    audiogramFromBin: LOCAL_SESSION_IDS.has(row.id),
    privateBlobFile: null,
    unfixedDefects: unfixedDefectsFor(row.id),
  }
})

export const HIMSA_13_PUBLISHED_FORMAT_TALLY = { 100: 1, 200: 7, 500: 11, 502: 10 } as const

/** SHA-256 of each licensed pack file's bytes. Paths are relative to licensed/. */
export const HIMSA_13_LICENSED_SHA256: readonly {
  readonly path: string
  readonly sha256: string
}[] = [
  {
    path: 'ACAM5_5.22.23.nhax',
    sha256: '04fe83088f28d44936c0bfbe5e6d7e8d3bb41a662a6339502242c90537b292c3',
  },
  {
    path: 'ACAM5_5.22.23_01.xml',
    sha256: '2066ece073e5fa9e541eafae3f90d705cde53a2674971d810ac673c7ddb8c454',
  },
  {
    path: 'ACAM5_5_5.22.23.docx',
    sha256: '74ff374d374b5338fb63533d412ba2ba9aed11312001f1a39a9c21c3a9ea9149',
  },
  {
    path: 'Affinity Suite 2.21 TestRecord.docx',
    sha256: '034f83332be0a662a3d1bd8931e65df99754c05c19177354f0c1d46ae5ef642e',
  },
  {
    path: 'Affinity Suite 2.21.0.nhax',
    sha256: 'a243ce6ce87614a008e932705f927426194d3f3a0788a625de85d398233f2601',
  },
  {
    path: 'Affinity Suite 2.21.0.xml',
    sha256: 'c2e29d5a03b28b313b019ada5a79c6ca6d169a077f69c10c887420090145e1c9',
  },
  {
    path: 'All_Records.nhax',
    sha256: 'b54a66156634e5336c206d06612f166f83f1ba26afb57de458421141804e7c0a',
  },
  {
    path: 'Audiogram Data Standard Support Matrix.doc',
    sha256: '900166c8922b59632730a7e87e1446a257d3cde691360c6d44b638205278031a',
  },
  {
    path: 'AudiologyEdge1.0.0.docx',
    sha256: 'c1f22554bb9e837276b956ece94521e34ef0648667be17febb4594106f2a80b5',
  },
  {
    path: 'AudiologyEdge1.0.0.nhax',
    sha256: 'c27f8f91365f832e71359ecdb65f23335b7fdb30300e9d1b97f3d199f026ad9b',
  },
  {
    path: 'AudiologyEdge1.0.0.xml',
    sha256: '57a472478cec478c5bb7c314b6b6adc169cce83ec16e15dd6239800b617dd3c0',
  },
  {
    path: 'AudiologyEdgeNoah1.0.0.nha',
    sha256: '639a943a7ec427a4076ebb2e72c2a567ceede4c320a1609b424f6441b3853147',
  },
  {
    path: 'AudioscanNoahModule26.1.1.docx',
    sha256: '840b54f3efc5a6254dfe477c720c8ee8a97dbd6e75cc58affe2793743a526b6a',
  },
  {
    path: 'AudioscanNoahModule26.1.1.nhax',
    sha256: '4e442b781d955272b00a7310d14443e97b7d09d0a9318449d5511691b9b29a49',
  },
  {
    path: 'AudioscanNoahModule26.1.1_01.xml',
    sha256: '0d10272eb28e77ce4bb908775b773344e5756a5a51a4f5b66f4373497bed2d1d',
  },
  {
    path: 'Avant Audiometer 3.2.docx',
    sha256: '309f418e26e946a512d9d504464317f9af42f280af55dc609c3aed5e44ea3604',
  },
  {
    path: 'Avant Audiometer 3.2.nhax',
    sha256: 'd6d8c34c76c07a8950fede8f3263e75576e2bd84e72ec072140868135ec04ba9',
  },
  {
    path: 'Avant Audiometer 3.2.xml',
    sha256: '53f648c4d0c9f0d7a94341cd9d04a32ab31fe09efabb9d0ffc91f5304ff28b9f',
  },
  {
    path: 'Baha Fitting Software 6.0.6 AUD.nhax',
    sha256: 'c849f7ba4a57f7f7367e5b15defbd71f7255e60e0b6d48c57e07a5f7569efbcf',
  },
  {
    path: 'Baha Fitting Software 6.0.6 AUD.xml',
    sha256: '2c7c1a9291b12f3b8aeb283bfb4ff06d0f0a948b99198e2a02b74afee44fe2b9',
  },
  {
    path: 'Baha Fitting Software 6.0.6.docx',
    sha256: '91ead1f70b0aeaaaac31153b620f9848a460841145539d8711870b40c5026192',
  },
  {
    path: 'Binary actions/1_100_Format100.bin',
    sha256: '3339adf03e61b0cb42153489da77853dd9f8cfff587a237b76be85460e37549c',
  },
  {
    path: 'Binary actions/1_200_ACAM5v5.22.23.bin',
    sha256: 'a58a6f6ebf168a55072a214f733ccc0ce965b575255b5c22f4a5dab4f2ef6745',
  },
  {
    path: 'Binary actions/1_200_AvantAUD3.2.bin',
    sha256: '831e2c3e202877188545a2febe394bfe7248bf72bd417f60d461e82f49894d52',
  },
  {
    path: 'Binary actions/1_200_CochlearBFS6.bin',
    sha256: '175f562af0a70315ecb134b661e12475c3cf89232a81133a6f9682919f8e2de7',
  },
  {
    path: 'Binary actions/1_200_Expressfit64.bin',
    sha256: '73a871f48c5e6f7e776fe74f8fea22db1e67f95efbfa9258b073471be2920d89',
  },
  {
    path: 'Binary actions/1_200_Oscilla Noah module4.5.0.bin',
    sha256: '49d7b7d5840d9dc7982d2371c742926016e3d5fe948a636834f3fcbad2613490',
  },
  {
    path: 'Binary actions/1_200_OTOsuite4.92.386.bin',
    sha256: '4bbda81b017a5a5f7795a0a2b31a08340946e7c4fce26397a0b7019295c593e1',
  },
  {
    path: 'Binary actions/1_200_Symphony3IP.bin',
    sha256: 'cbd3767d7179220d20a478dad18a350cc95afe4e8dbadf8eaed4137220786404',
  },
  {
    path: 'Binary actions/1_500_Format500CNTandDNT.bin',
    sha256: 'ef5b6c2967ed4e99c7ffdc8bafc44e18ba596bb47e24c4c9ddb41d46db90e66f',
  },
  {
    path: 'Binary actions/1_500_FuelMedicalAudioEdge1.0.0.bin',
    sha256: '2977c210fd9e590730e3d1ca6f10a55c0ce90babc4e2814613bbb9364b79c81c',
  },
  {
    path: 'Binary actions/1_500_JabraLivelyHearingCorporation.bin',
    sha256: 'b41b536ba25ff564dba40b8ac1b20892abbba1e96276bbaad6ee857b0228bfdb',
  },
  {
    path: 'Binary actions/1_500_Noah 4 Audiogram Module1.5.bin',
    sha256: 'cae162d3520c472d84dee41da9326aa417d3dc838b0409eb254e9015fd598717',
  },
  {
    path: 'Binary actions/1_500_OtoKiosk 1.0.bin',
    sha256: 'f91298c1584fe861a65dd9dbfb8545d04bf7c197f6ea960f900f99329419222e',
  },
  {
    path: 'Binary actions/1_500_OtometricsMeasure6.4.0.bin',
    sha256: 'e95bb0dc62b296b931edf64bf244bc4bc8990ec99728689856db20e1b8298d4f',
  },
  {
    path: 'Binary actions/1_500_OtoPad1.0.bin',
    sha256: '9e8f5659e9078c6ba13268b0f0085c5a1af09c1848375d100c98523321cc0879',
  },
  {
    path: 'Binary actions/1_500_Primus Module4.0.0.0.bin',
    sha256: 'f5087bd015f41dc3564c171c7258f4496a3ff4a529b3ecf1ce051570bd62e490',
  },
  {
    path: 'Binary actions/1_500_SHOEBOX Audiometry.bin',
    sha256: 'ffbf0ce577ff4d383d3b8eb5fbeb4d95a4d259dadc3ecf27c22e4e074f6a270f',
  },
  {
    path: 'Binary actions/1_500_Synergy4.0.8.bin',
    sha256: 'd5256fac80da3a49cb1a7c7f390486f13ef1ecdf1bb884c346eefd15145655cf',
  },
  {
    path: 'Binary actions/1_500_Unity6.4.0.bin',
    sha256: 'aa9d23f3121fb457832de27273d993e2b470c33843c08972739f70f050024d13',
  },
  {
    path: 'Binary actions/1_502_Affinity Suite2.21.0.bin',
    sha256: '50460732c069d9f8a5a7e8a88e2cd4e3d1a418b1d2659f0b12f8d15de5267f43',
  },
  {
    path: 'Binary actions/1_502_AudioscanNoahModule26.1.1.bin',
    sha256: '63718118d79dd80796476a2e3787556a432dfb08c9103192a8efd5384a11412a',
  },
  {
    path: 'Binary actions/1_502_Callisto Suite1.20.0.bin',
    sha256: '50460732c069d9f8a5a7e8a88e2cd4e3d1a418b1d2659f0b12f8d15de5267f43',
  },
  {
    path: 'Binary actions/1_502_Format502Record.bin',
    sha256: 'b8bd1eb4ef3d345be9df3dfcb9f21b0a650cccf6d1ca586142715f66a2c7b977',
  },
  {
    path: 'Binary actions/1_502_GSI Suite2.11.0.bin',
    sha256: 'ea103c677ef2f090f2959549b8ccdd511ff9af9c07574bab696a29a91754ca4e',
  },
  {
    path: 'Binary actions/1_502_KUDUwave1.2.0.0.bin',
    sha256: '87b0e37d6968db4705788dd3ca62917672b4c706cb51298a7679257c2bde9bc2',
  },
  {
    path: 'Binary actions/1_502_Maestro1.26.1.bin',
    sha256: '132b6b7a0032f048d23bcb394c301b7f2143494637ac6ad56eef61fb2e5cd0a3',
  },
  {
    path: 'Binary actions/1_502_MedRx Studio1.3.bin',
    sha256: '72bc28efe362b93bc0004d8e6bff0abb4a7fa72f85639ad06a287bd44fb150b1',
  },
  {
    path: 'Binary actions/1_502_OtoAccess2.2.bin',
    sha256: 'd0583c8040384bcec2dd23fc6d9fd7951f5aa7217c0b699ac7850f7bf960877c',
  },
  {
    path: 'Binary actions/1_502_SentiSentiero2.0.0.19113.bin',
    sha256: '53095e399934c432ae43352191b0fbde4aa2aff102061e3c9c4f26f18373dd11',
  },
  {
    path: 'Binary actions/ENTStatistics6.0.txt',
    sha256: 'c49f9d5ef235961079beb23fa612063b0772676fa7839fbb0062ca5563c6a9ba',
  },
  {
    path: 'Binary actions/Measure6.4.0.txt',
    sha256: 'bb8b0ed4b7d323ebcf1afd8bf7f8781a8f587151797109517e13da6d62f85b7b',
  },
  {
    path: 'Callisto Suite 1.20 TestRecord.docx',
    sha256: 'b85ad13a2a074a5d396fa10cdf8732de84eb090a7f93da0f91517b0c9886317c',
  },
  {
    path: 'Callisto Suite 1.20.0.nhax',
    sha256: '87b42089ba23dd0a3db81e970e626f8b95545eb79d29530bf4af063caf618327',
  },
  {
    path: 'Callisto Suite 1.20.0.xml',
    sha256: '3bf02cee02d9df3add6bd1ce15f5dde0688080eeb47f34d98ace58b58cba7beb',
  },
  {
    path: 'EXPRESSfit 6.4.docx',
    sha256: '1b4599a183a130d8d606977e4a54a8062bd1a7ba33344ff91d72aba394623ee7',
  },
  {
    path: 'Expressfit 6.4.nhax',
    sha256: '718d90e09c02930a9b0ecf0f3350e6982f7ca33a7bd5259d74a172fca745535a',
  },
  {
    path: 'Expressfit 6.4.xml',
    sha256: 'd6157c58efbcbd2620dd8d8cbec0d880dc3c36b6daa9126245a3993f9f0b8895',
  },
  {
    path: 'Format 100 Test Audiogram.docx',
    sha256: '8bfad8dec05b51e4daf57df25d45c2c42e1c0bab65bf908a5dce6ac103311130',
  },
  {
    path: 'Format 100 Test Audiogram.nhax',
    sha256: '2f76e1afea3e0741d74b009ce514ab2f3c617d2df1ca95a0148885d00081be6d',
  },
  {
    path: 'Format 100 Test Audiogram.xml',
    sha256: '6e0ea8f50a6dd910ede147ae91516c8b7f3b6f0706a9949b4ed4c20ad6e2fc63',
  },
  {
    path: 'Format500CNTDNT.nhax',
    sha256: '05b2c245141dffc33e2fdc7855b00e70686ce81cebabe7097a44c12070f04743',
  },
  {
    path: 'Format500CNTDNT.xml',
    sha256: '37f2f34869f05ef07ee0e1e0b7af1133f3218ffd2b194a35fd658d7a45f7f211',
  },
  {
    path: 'Format500CouldNotTestDidNotTestInsertPhones.docx',
    sha256: 'ccc79a9e2309a806b8c678c1d555284a36c2d61d912fce24dfa222e8b72a8042',
  },
  {
    path: 'Format502AudSample.docx',
    sha256: '663b00912d7c98cd5e1cbfc1cf49eccf2c5992e49c431197669ca1f0664ded6c',
  },
  {
    path: 'Format502AudSample.nhax',
    sha256: '5f6e9f64b95c56ca5513bd9505d2644b1b40b8c1284d05f6cc2ee186ef5666f0',
  },
  {
    path: 'Format502AudSample.xml',
    sha256: '6198a95f5e587fb6fd50fd9d3db0efda357214a3bec5010be52528b5f1b66f1c',
  },
  {
    path: 'GSI Suite 2.11.docx',
    sha256: '06125b18911665cdfb21043fe57f96b108b6ffd0374e7beb1456862a5e9ed93f',
  },
  {
    path: 'GSI Suite 2.11.nhax',
    sha256: '1131f021aa51b3ed54874041eb660a12ca4b4fedf8c94dc0ea40c414ea495e50',
  },
  {
    path: 'GSI Suite 2.11.xml',
    sha256: 'be23555dc878a7a7c67ee1051f152f9bb2bf46e152d2c1fe007e7e13087b9e2a',
  },
  {
    path: 'INNOFORCEENTstatistics6.0.1934.docx',
    sha256: '7396d4505222a3f044754d3989bb010c78842aa3b7f0bcd54fa657bad60d7354',
  },
  {
    path: 'INNOFORCEENTstatistics6.0.1934.nhax',
    sha256: '68e730fb96ea0f422306d152e8366308da4a12bd1b45c07e7391fb6741603a25',
  },
  {
    path: 'INNOFORCEENTstatistics6.0.1934.xml',
    sha256: '8aad2d7dc06b243a56a22927005fc7f3291dc30ef8b5358d058000c6703c4d08',
  },
  {
    path: 'Jabra Enhance v1.0.0.docx',
    sha256: '6576872636d766f2fadd0b92397de9a8c2bc3752c213e1f36fbcdb6686c5a14a',
  },
  {
    path: 'Jabra Enhance v1.0.0.nhax',
    sha256: 'db0e7662806da37b8757ffa116688571935583d79b1b4dd61d0ad10920143574',
  },
  {
    path: 'Jabra Enhance v1.0.0.xml',
    sha256: '49ad2d98be6ac2fa626562b6d6dd4fc2a76cdf1b87f8413b6e0814da189c73e6',
  },
  {
    path: 'KUDUwave 1.2.0.0.nhax',
    sha256: 'bbf1ffa3a6c1fb9100a61cc0921ec74d255025a346a00bb448170721b62aea25',
  },
  {
    path: 'KUDUwave 1.2.0.0.xml',
    sha256: '7ffb4901e64b19cec5dea427489434c4a9c5dccfa87c90c724d7bb7c54530f8b',
  },
  {
    path: 'KUDUwaveNoahModule1.2.0.0.docx',
    sha256: '4df3d3f476963b184fd45c1339286880e7769170e2027f767015a6b6059b0d1c',
  },
  {
    path: 'Maestro 1.26.1.docx',
    sha256: 'dfc8e2fbc2e33bf5c7ca9225617130d43c0135eab420e936cee26cd9ea88071a',
  },
  {
    path: 'Maestro 1.26.1.nhax',
    sha256: 'd9ca9b9f037366b4a0704125422927042f0b28a8939de849a51ea4819b229f5b',
  },
  {
    path: 'Maestro 1.26.1.xml',
    sha256: '4b2632c98baeac3e6176ca1b50d04ec25b7332b00e9655129975df45a8ff5768',
  },
  {
    path: 'Measure6.4.0.docx',
    sha256: '8a7202d3b567b2085ce88e71131ccc28cd764006da25ef29a6a092ab67a38be7',
  },
  {
    path: 'Measure6.4.0.nhax',
    sha256: '025954350045cb368ec9d2de981fa0c85a0464bb5fcda1ee3cfc6de54cb9bb3b',
  },
  {
    path: 'Measure6.4.0.xml',
    sha256: 'cfc589ea1be20daf7afb26e8dab4b7fd03504b7ccd101a21c82f956fa83d84d9',
  },
  {
    path: 'MedRx Studio 1.3.docx',
    sha256: 'c539fcf6318184d7a15816b35d54929fa7992ced9a381d67c3e07755d9054016',
  },
  {
    path: 'MedRx Studio 1.3.nhax',
    sha256: 'c5518ae06839812413920d0ff165a1c822946eabc1fd441c3b80958dd5c6a350',
  },
  {
    path: 'MedRx Studio 1.3.xml',
    sha256: 'dae1c2eb3388a60b9521caf764d12932c0dbcf4e36c3a8500196f2c5c7f5738b',
  },
  {
    path: 'Noah4AudiogramModule1.5.docx',
    sha256: '6fc648ecb45c8a18233fdd27d8f10bc3625191007cef8f403d69a73d4f8253af',
  },
  {
    path: 'Noah4AudiogramModule1.5.nhax',
    sha256: 'ea668499b0536e2f1a3834cc5e2bacf0ca3584ff6add4bb6e0a6102342392abb',
  },
  {
    path: 'Noah4AudiogramModule1.5.xml',
    sha256: 'c91de21bb813bf8d018e24e721faa1f922e67454823c79ed9fa5951fa11aaea6',
  },
  {
    path: 'Oscilla AudioConsole 4.5.0.nhax',
    sha256: 'd99dc4198595a7cff63dc1bb79764c5b810e9247960f2f0b361d01ce4eb6a7e3',
  },
  {
    path: 'Oscilla AudioConsole 4.5.0.xml',
    sha256: '1b15fe6c75d49da190123d7c3d16a95e58d0cebb0ffa1c15733804f79b15b7bb',
  },
  {
    path: 'OscillaAudioConsole 4.5.0.docx',
    sha256: '20b3a853dbf76614c349baa95701fd2cc2f967e4b24b65761e237a8b17d5aaa3',
  },
  {
    path: 'OtoAccess2.2.docx',
    sha256: '5afc338c03c0645846632f0acd4f7579f6eb44a6972a3dee84ae67b5513c0214',
  },
  {
    path: 'OtoAccess2.2.nhax',
    sha256: 'c586050f03c6650344cd25bc6104a0444b7e98bfa1a32dc9b2eece8447efbf86',
  },
  {
    path: 'OtoAccess2.2.xml',
    sha256: 'ecefcd5c6981ea67712a18c0b47903922b7214b76c4792e01fb8497b403a5216',
  },
  {
    path: 'OtoKiosk 1.0.docx',
    sha256: '00c9bbcff349a6f3df51017163d10e685c8fcd5a697b2b1f63cd29cde53c5ab0',
  },
  {
    path: 'OtoKiosk 1.0.nhax',
    sha256: '093af9cc7891fc5aa9f99d51feed04d95b778a083385d55291a303d0b7cc2f7a',
  },
  {
    path: 'OtoKiosk.xml',
    sha256: '73898f557799ce2394214eaedef316b043006fde833bc818044c10b8813dab9f',
  },
  {
    path: 'OtometricsMeasure6.4.0.docx',
    sha256: '4bc296246cc365e8b299dd1e19c90bb92ae756420911cba405bb599ea6e5043d',
  },
  {
    path: 'OtometricsMeasure6.4.0.nhax',
    sha256: 'b265a9338f8e394e9a77e11bc79b5e42410158ea31448b6f67a106730d7c8751',
  },
  {
    path: 'OtometricsMeasure6.4.0.xml',
    sha256: '4117ada49a0f5c147fa61df56bf46b4d5fad4506e13a806e4ce2d7334cfa245c',
  },
  {
    path: 'OtoPad 1.0.docx',
    sha256: '1ff47dce231c40d2f04260c6a42f8f3041e3fa6309dc7b9ed4131e6a84e94e83',
  },
  {
    path: 'OtoPad 1.0.nhax',
    sha256: 'f9e5a27aeb99ba395c0d447717852772f7036244720700b720965548d7ac470b',
  },
  {
    path: 'OtoPad.xml',
    sha256: '1313262d94e17f3a94596327fb00d0c226ca1ba1a00c1bd25d56a8c2b51c0631',
  },
  {
    path: 'Otosuite 4.92.3.386.docx',
    sha256: '93c39c695686044f68dc2902c468931e35c1845b9d0a6ac196077fa569705448',
  },
  {
    path: 'Otosuite 4.92.3.386.nhax',
    sha256: 'dc591a3538e94fa2dc7b18d2ad1daad8fb4fc75d90ca383df280aeb578e0a72a',
  },
  {
    path: 'Otosuite 4.92.3.386.xml',
    sha256: '742699be46f743ec63b9d3c9f9038ba36d6abab86466abbfeb83d5a59d15e463',
  },
  {
    path: 'Primus 4.0.0.0.nhax',
    sha256: 'b3e592a173962845257cee68e8342668e09e852928060985b7a2ffebece798f2',
  },
  {
    path: 'Primus 4.0.0.0.xml',
    sha256: '2db85393431c99b33a77f2e5383d2a53057190cd39a9a68ccbf1c88306580490',
  },
  {
    path: 'Primus_4.0.0.0.docx',
    sha256: '40ac15fcc16f94c07ca47f6ab1d09a98a332bd70dfe263ac7a6ff81b7215f8d6',
  },
  {
    path: 'SentiSentieroNoahConnectorOtomotricsBioLogicNoahConnector 2.0.0.19113.docx',
    sha256: 'b58045b611b31c2c545f19ec4c5cb27657a737b990e47c27291137ed32b0a5b8',
  },
  {
    path: 'SentiSentieroNoahConnectorOtomotricsBioLogicNoahConnector 2.0.0.19113.nhax',
    sha256: 'c6e3b8b957cffdf47ec1973939f82e76c7d701ee0723503003434f36a5b8c7c4',
  },
  {
    path: 'SentiSentieroNoahConnectorOtomotricsBioLogicNoahConnector 2.0.0.19113.xml',
    sha256: 'e02a98e61a8ad920e8ed37c848589f0da048d5bfa5f7eafbe04f140f7248ba3a',
  },
  {
    path: 'SHOEBOX5.2AUD.nhax',
    sha256: '130dec1ad103b5362400ac0419ba99ae0c410d610325cbdd63205d27d7fa5f55',
  },
  {
    path: 'SHOEBOX5.2AUD.xml',
    sha256: '306e842de0519a3c822f431e3fb80770eb97ad83d966e693931e87e24632e2cc',
  },
  {
    path: 'SHOEBOXPro5.2.docx',
    sha256: 'c9415b70b23ab923141c201a98206d73fffc7aabb88a9d1cc4faffa9112d3d2b',
  },
  {
    path: 'Symphony 3.0 IP.docx',
    sha256: '2d5f1a013b19d5234d8f2f32ceb86af69c483fb90cf2741beb9550756a31486f',
  },
  {
    path: 'Symphony 3.0 IP.nhax',
    sha256: 'eb78c491479da9249d6e640c28aa98cc76a2e81754056f7ab2807a66556460f4',
  },
  {
    path: 'Symphony 3.0 IP.xml',
    sha256: '3205e9b241268a76bae9734ce018d4ec0b396eb1ef0cba799d0dccf089fd989a',
  },
  {
    path: 'Synergy 4.0.8.docx',
    sha256: 'fbe62e96e681ef38b4babc7cb4f5e4c8db2d4c8e877dd659ec59ea147f479e9a',
  },
  {
    path: 'Synergy 4.0.8.nhax',
    sha256: '59c9b0952742d37d55eb260f65eefab6a09559d40f1d894a836dd84cf873e71f',
  },
  {
    path: 'Synergy 4.0.8.xml',
    sha256: '09e3202ff11d43159a24f3847a2809a2deb2afbc4aa32d3e0cab55de312b37d9',
  },
  {
    path: 'Template.docx',
    sha256: '5f2adba4d2078747df40bc8b2506ea52d9c7ef7ce49e41dfcc657511d11e98bc',
  },
  {
    path: 'Unity6.4.0.docx',
    sha256: 'a193c822f13f8694fb2c7a74b3f641dd7753f7e35772788fbe2b753a1ac463a1',
  },
  {
    path: 'Unity6.4.0.nhax',
    sha256: '196f4716c2c3f1bd1c464ea56001bd2fce0d6bb8db77b1f54d7484d3c105fa9f',
  },
  {
    path: 'Unity6.4.0.xml',
    sha256: '01ea9a2046c102fc6b60854872c8339329d6f9a6db3beb103e001b28de2c8e98',
  },
]
