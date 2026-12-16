/* 아키 화면 설정(공개 값만).
   배포된 사이트에서는 비워 두면 같은 사이트의 ../report/ 화면에 빌드 때 들어간
   Supabase 주소와 publishable 키를 읽어 쓴다. 자격증명은 저장소에 넣지 않는다.
   내 컴퓨터에서 시험할 때만 아래 두 칸을 채우고, 채운 채로 올리지 않는다.
   service_role 키, Gemini 키는 절대 여기에 넣지 않는다. */
window.AKI_CONFIG = {
  supabaseUrl: '',
  supabaseKey: ''
};
