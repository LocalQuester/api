# GCP 배포: 도메인 없이 시작

API는 Cloud Run 기본 HTTPS 주소(`https://…run.app`)를 사용한다. 웹도 고정된 HTTPS 주소가 있어야 OAuth 로그인 완료 후 돌아갈 수 있다. 발표 전에는 Vercel의 고정 프로젝트 도메인을 사용할 수 있다. 배포 미리보기 URL은 배포마다 바뀌므로 `WEB_ORIGIN`으로 쓰지 않는다.

## 선행 조건

- GCP 프로젝트 `project-54a9d1b2-6577-4dff-884`에 활성 결제 계정 연결
- 서울 리전 `asia-northeast3` 사용
- Cloud Run, Cloud Build, Artifact Registry, Cloud SQL Admin, Secret Manager API 활성화
- Cloud SQL PostgreSQL 17 인스턴스와 `localquester` DB 생성. PostGIS는 첫 마이그레이션에서 활성화된다.
- Cloud Run 서비스와 마이그레이션 작업의 서비스 계정에 Cloud SQL Client, 필요한 Secret Manager Secret Accessor 권한 부여
- Google OAuth 웹 애플리케이션 Client ID/Secret, Kakao Login REST API 키/Client secret 준비

## DB 연결 비밀값

Secret Manager에 `database-url` 비밀값을 만든다. Cloud Run의 Cloud SQL 연결을 사용하므로 URL의 `host` 쿼리는 Unix 소켓 디렉터리다. 사용자와 비밀번호는 URI 인코딩한다.

```text
postgresql://DB_USER:ENCODED_PASSWORD@localhost:5432/localquester?host=/cloudsql/project-54a9d1b2-6577-4dff-884:asia-northeast3:INSTANCE_ID
```

`google-client-id`, `google-client-secret`, `kakao-client-id`, `kakao-client-secret` 비밀값도 생성한다. 로컬 `.env`나 쉘 명령에 운영 키를 기록하지 않는다.

## 빌드와 마이그레이션

아래 명령은 이 변경이 반영된 API 저장소를 Cloud Shell에 체크아웃하고 저장소 루트에서 실행한다. 로컬에 Google Cloud CLI가 설치되어 있으면 로컬 `api` 디렉터리에서도 실행할 수 있다. `INSTANCE_ID`는 실제 Cloud SQL 인스턴스 ID로 바꾼다.

```bash
PROJECT_ID=project-54a9d1b2-6577-4dff-884
REGION=asia-northeast3
INSTANCE_ID=localquester-db
CONNECTION_NAME="$PROJECT_ID:$REGION:$INSTANCE_ID"
IMAGE="$REGION-docker.pkg.dev/$PROJECT_ID/api/localquester-api:latest"

gcloud config set project "$PROJECT_ID"
gcloud services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com sqladmin.googleapis.com secretmanager.googleapis.com
gcloud artifacts repositories create api --repository-format=docker --location="$REGION"
gcloud builds submit --tag "$IMAGE" .

gcloud run jobs create localquester-migrate \
  --image "$IMAGE" --region "$REGION" \
  --set-cloudsql-instances "$CONNECTION_NAME" \
  --set-secrets DATABASE_URL=database-url:latest \
  --command npm --args run,db:migrate
gcloud run jobs execute localquester-migrate --region "$REGION" --wait
```

기존 작업이 있으면 `jobs create` 대신 `jobs update`를 사용한다. 마이그레이션이 성공한 뒤 API를 배포한다. Cloud SQL 연결과 비밀값 접근 권한은 작업과 서비스 모두에 필요하다.

## API 배포

`WEB_ORIGIN`에는 웹의 고정 HTTPS origin을 넣는다. 처음 배포 후 출력되는 Cloud Run URL을 `PUBLIC_API_URL`로 설정한다.

```bash
WEB_ORIGIN=https://YOUR-WEB-HOST

gcloud run deploy localquester-api \
  --image "$IMAGE" --region "$REGION" \
  --allow-unauthenticated \
  --add-cloudsql-instances "$CONNECTION_NAME" \
  --set-secrets DATABASE_URL=database-url:latest,GOOGLE_CLIENT_ID=google-client-id:latest,GOOGLE_CLIENT_SECRET=google-client-secret:latest,KAKAO_CLIENT_ID=kakao-client-id:latest,KAKAO_CLIENT_SECRET=kakao-client-secret:latest \
  --set-env-vars "WEB_ORIGIN=$WEB_ORIGIN" \
  --min-instances=0 --max-instances=2

API_URL=$(gcloud run services describe localquester-api --region "$REGION" --format='value(status.url)')
gcloud run services update localquester-api --region "$REGION" \
  --update-env-vars "PUBLIC_API_URL=$API_URL"
curl -fsS "$API_URL/health"
```

`--allow-unauthenticated`은 OAuth 콜백과 공개 `/health` 진입에 필요하다. 사용자 정보 API는 세션 Bearer 토큰으로 보호된다.

## OAuth와 웹 연결

1. Google OAuth 웹 클라이언트의 승인된 리디렉션 URI에 `$API_URL/auth/google/callback` 등록.
2. Kakao Developers에서 Kakao Login을 켜고 REST API 키의 리디렉션 URI에 `$API_URL/auth/kakao/callback` 등록. REST API 키의 Client secret도 위 Secret Manager 값과 일치시킨다.
3. 웹 배포 환경에 `API_URL=$API_URL` 설정 후 재배포.
4. 웹의 카카오·구글 버튼을 각각 눌러 로그인, `/home`, 새로고침 후 세션 유지, 로그아웃까지 확인.

카카오맵은 별도 JavaScript 키와 웹 도메인 등록이 필요하며 지도 화면을 구현할 때 연결한다.
