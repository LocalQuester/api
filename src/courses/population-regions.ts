const groups = {
  '부산': '금정구 동구 서구 영도구',
  '대구': '남구 서구 군위군',
  '인천': '강화군 옹진군',
  '경기': '가평군 연천군 동두천시',
  '강원': '고성군 삼척시 양구군 양양군 영월군 정선군 철원군 태백시 평창군 홍천군 화천군 횡성군',
  '충북': '괴산군 단양군 보은군 영동군 옥천군 제천시',
  '충남': '공주시 금산군 논산시 보령시 부여군 서천군 예산군 청양군 태안군',
  '전북': '고창군 김제시 남원시 무주군 부안군 순창군 임실군 장수군 정읍시 진안군',
  '전남': '강진군 고흥군 곡성군 구례군 담양군 보성군 신안군 영광군 영암군 완도군 장성군 장흥군 진도군 함평군 해남군 화순군',
  '경북': '고령군 문경시 봉화군 상주시 성주군 안동시 영덕군 영양군 영주시 영천시 울릉군 울진군 의성군 청도군 청송군',
  '경남': '거창군 고성군 남해군 밀양시 산청군 의령군 창녕군 통영시 하동군 함안군 함양군 합천군',
};

export const populationRegions = Object.entries(groups)
  .flatMap(([province, districts]) =>
    districts.split(' ').map(district => `${province} ${district}`)
  );

export function isPopulationRegion(region: unknown): region is string {
  return typeof region === 'string'
    && populationRegions.includes(region.trim());
}

export function normalizePopulationRegion(value: unknown): string | null {
  if (typeof value !== 'string') return null;

  const region = value.trim().replace(/\s+/g, ' ');

  const normalized = region
    .replace(/^강원특별자치도\s+/, '강원 ')
    .replace(/^전북특별자치도\s+/, '전북 ')
    .replace(/^강원도\s+/, '강원 ')
    .replace(/^경기도\s+/, '경기 ')
    .replace(/^충청북도\s+/, '충북 ')
    .replace(/^충청남도\s+/, '충남 ')
    .replace(/^전라북도\s+/, '전북 ')
    .replace(/^전라남도\s+/, '전남 ')
    .replace(/^경상북도\s+/, '경북 ')
    .replace(/^경상남도\s+/, '경남 ')
    .replace(/^부산광역시\s+/, '부산 ')
    .replace(/^대구광역시\s+/, '대구 ')
    .replace(/^인천광역시\s+/, '인천 ');

  if (isPopulationRegion(normalized)) {
    return normalized;
  }

  const matches = populationRegions.filter(
    item => item.split(' ').slice(1).join(' ') === normalized
  );

  return matches.length === 1 ? matches[0] : null;
}
