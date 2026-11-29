# BrewCraft API Documentation

## Overview

The BrewCraft API provides programmatic access to homebrewing recipe management, batch tracking, inventory control, and brewing profiles. Built on REST principles with JSON request/response bodies.

### Base URL
- **Development**: `http://localhost:3000`
- **Production**: `https://api.brewcraft.app`

### Versioning
Current version: `v1` (included in path as `/api/`)

### Authentication
JWT-based authentication using Bearer tokens. All endpoints except `/api/auth/register`, `/api/auth/login`, `/api/styles`, and `/health` require authentication.

### Rate Limits
| Endpoint Group | Window | Max Requests |
|---------------|--------|--------------|
| General API | 15 minutes | 100 |
| Auth (register/login) | 15 minutes | 10 |
| Webhooks | 1 minute | 30 |

Rate limit headers included in responses:
- `RateLimit-Limit`: Maximum requests allowed
- `RateLimit-Remaining`: Remaining requests in window
- `RateLimit-Reset`: Unix timestamp when window resets

---

## Authentication

### JWT Flow

#### Register
```http
POST /api/auth/register
Content-Type: application/json

{
  "email": "brewer@example.com",
  "password": "securepassword123",
  "name": "John Brewer"
}
```

**Response (201 Created)**
```json
{
  "data": {
    "user": {
      "id": "uuid",
      "email": "brewer@example.com",
      "name": "John Brewer",
      "createdAt": "2024-01-15T10:30:00.000Z",
      "updatedAt": "2024-01-15T10:30:00.000Z"
    },
    "token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
  }
}
```

#### Login
```http
POST /api/auth/login
Content-Type: application/json

{
  "email": "brewer@example.com",
  "password": "securepassword123"
}
```

**Response (200 OK)**
```json
{
  "data": {
    "user": {
      "id": "uuid",
      "email": "brewer@example.com",
      "name": "John Brewer",
      "createdAt": "2024-01-15T10:30:00.000Z",
      "updatedAt": "2024-01-15T10:30:00.000Z"
    },
    "token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
  }
}
```

#### Get Current User
```http
GET /api/auth/me
Authorization: Bearer <token>
```

**Response (200 OK)**
```json
{
  "data": {
    "id": "uuid",
    "email": "brewer@example.com",
    "name": "John Brewer",
    "createdAt": "2024-01-15T10:30:00.000Z",
    "updatedAt": "2024-01-15T10:30:00.000Z"
  }
}
```

### Token Format
- **Algorithm**: HS256
- **Claims**: `userId`, `email`, `iat`, `exp`
- **Expiration**: 7 days (configurable via `JWT_EXPIRES_IN`)
- **Header**: `Authorization: Bearer <token>`

---

## Error Handling

### Standard Error Format
All errors follow a consistent structure:

```json
{
  "code": "ERROR_CODE",
  "message": "Human-readable description",
  "details": {},
  "statusCode": 400
}
```

### HTTP Status Codes
| Code | Description |
|------|-------------|
| 200 | Success |
| 201 | Created |
| 204 | No Content |
| 400 | Bad Request / Validation Error |
| 401 | Unauthorized (invalid/expired token) |
| 403 | Forbidden |
| 404 | Not Found |
| 409 | Conflict (duplicate resource, version mismatch) |
| 422 | Unprocessable Entity |
| 429 | Rate Limit Exceeded |
| 500 | Internal Server Error |

### Error Codes
| Code | Status | Description |
|------|--------|-------------|
| `VALIDATION_ERROR` | 400 | Request body/query validation failed |
| `INVALID_CREDENTIALS` | 401 | Invalid email or password |
| `EMAIL_EXISTS` | 409 | Email already registered |
| `UNAUTHORIZED` | 401 | Missing or invalid authorization header |
| `INVALID_TOKEN` | 401 | JWT verification failed |
| `TOKEN_EXPIRED` | 401 | JWT has expired |
| `NOT_FOUND` | 404 | Resource not found |
| `CONFLICT` | 409 | Resource modified by another request (ETag mismatch) |
| `RATE_LIMIT_EXCEEDED` | 429 | Too many requests |
| `INTERNAL_ERROR` | 500 | Unexpected server error |

### Validation Error Details
For `VALIDATION_ERROR`, the `details` field contains field-level errors:
```json
{
  "code": "VALIDATION_ERROR",
  "message": "Request validation failed",
  "details": {
    "email": ["Invalid email format"],
    "password": ["Password must be at least 8 characters"]
  },
  "statusCode": 400
}
```

---

## Pagination

### Query Parameters
| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `page` | integer | 1 | Page number (min: 1) |
| `limit` | integer | 20 | Items per page (min: 1, max: 100) |
| `sortBy` | string | - | Field to sort by |
| `sortOrder` | enum | - | `asc` or `desc` |

### Response Format
```json
{
  "data": [...],
  "meta": {
    "page": 1,
    "limit": 20,
    "total": 150,
    "totalPages": 8
  }
}
```

---

## Resource Documentation

### Authentication Endpoints

| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/api/auth/register` | Register new user |
| POST | `/api/auth/login` | Login user |
| GET | `/api/auth/me` | Get current user profile |

---

### Recipes

**Base Path**: `/api/recipes`

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/` | List user recipes |
| POST | `/` | Create recipe |
| GET | `/:id` | Get recipe by ID |
| PUT | `/:id` | Full update recipe |
| PATCH | `/:id` | Partial update recipe |
| DELETE | `/:id` | Delete recipe |
| POST | `/:id/batches` | Create batch from recipe |
| GET | `/:id/versions` | List recipe versions |
| POST | `/:id/versions/:version/restore` | Restore recipe version |
| POST | `/import` | Import recipes (BeerXML/BeerJSON) |
| GET | `/:id/export` | Export recipe (BeerXML/BeerJSON/PDF) |

#### List Recipes
```http
GET /api/recipes?page=1&limit=20&sortBy=updatedAt&sortOrder=desc&search=ipa&styleCode=18B&favorite=false
Authorization: Bearer <token>
```

**Query Parameters**:
- `search` (string): Search name/description
- `styleCode` (string): Filter by BJCP style code
- `favorite` (boolean): Filter public recipes

#### Create Recipe
```http
POST /api/recipes
Authorization: Bearer <token>
Content-Type: application/json

{
  "name": "American IPA",
  "description": "A hoppy American IPA",
  "styleId": "18B",
  "batchSize": 20,
  "boilSize": 25,
  "boilTime": 60,
  "efficiency": 75,
  "ingredients": [
    {
      "name": "2-Row Malt",
      "type": "grain",
      "amount": 4.5,
      "unit": "kg",
      "color": 3
    },
    {
      "name": "Cascade",
      "type": "hop",
      "amount": 30,
      "unit": "g",
      "time": 60,
      "alphaAcid": 5.5
    }
  ],
  "mashSteps": [
    {
      "name": "Saccharification",
      "type": "infusion",
      "stepTemp": 67,
      "stepTime": 60
    }
  ],
  "fermentationSteps": [
    {
      "name": "Primary",
      "type": "primary",
      "temperature": 19,
      "duration": 14
    }
  ],
  "notes": "Dry hop on day 5",
  "isPublic": false
}
```

#### Import Recipes
```http
POST /api/recipes/import
Authorization: Bearer <token>
Content-Type: multipart/form-data

file: <recipe.xml or recipe.json>
```

#### Export Recipe
```http
GET /api/recipes/:id/export?format=beerjson
Authorization: Bearer <token>
```

---

### Batches

**Base Path**: `/api/batches`

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/` | List user batches |
| POST | `/` | Create batch |
| GET | `/:id` | Get batch by ID |
| PUT | `/:id` | Full update batch |
| PATCH | `/:id` | Partial update batch |
| DELETE | `/:id` | Delete batch |
| POST | `/:id/measurements` | Add fermentation measurement |
| GET | `/:id/measurements` | List measurements |
| PUT | `/:id/measurements/:measurementId` | Update measurement |
| DELETE | `/:id/measurements/:measurementId` | Delete measurement |
| POST | `/:id/deduct-inventory` | Deduct ingredients from inventory |
| GET | `/:id/shopping-list` | Generate shopping list |

#### List Batches
```http
GET /api/batches?page=1&limit=20&status=fermenting&recipeId=uuid
Authorization: Bearer <token>
```

**Query Parameters**:
- `status` (enum): `planned`, `brewing`, `fermenting`, `conditioning`, `completed`, `archived`
- `recipeId` (uuid): Filter by recipe

#### Create Batch
```http
POST /api/batches
Authorization: Bearer <token>
Content-Type: application/json

{
  "recipeId": "uuid",
  "name": "Batch #1 - American IPA",
  "status": "planned",
  "brewDate": "2024-02-15",
  "notes": "First brew of this recipe"
}
```

#### Add Measurement
```http
POST /api/batches/:id/measurements
Authorization: Bearer <token>
Content-Type: application/json

{
  "date": "2024-02-20T10:00:00.000Z",
  "gravity": 1.045,
  "temperature": 19,
  "ph": 4.2,
  "notes": "Active fermentation"
}
```

---

### Inventory

**Base Path**: `/api/inventory`

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/` | List inventory items |
| POST | `/` | Create inventory item |
| GET | `/:id` | Get inventory item |
| PUT | `/:id` | Full update item |
| PATCH | `/:id` | Partial update item |
| DELETE | `/:id` | Delete item |
| POST | `/bulk` | Bulk upsert items |

#### List Inventory
```http
GET /api/inventory?page=1&limit=20&kind=grain&lowStock=false
Authorization: Bearer <token>
```

**Query Parameters**:
- `kind` (enum): `grain`, `hop`, `yeast`, `adjunct`, `water`, `misc`, `equipment`
- `lowStock` (boolean): Items with amount ≤ 10

#### Create Item
```http
POST /api/inventory
Authorization: Bearer <token>
Content-Type: application/json

{
  "name": "2-Row Malt",
  "type": "grain",
  "amount": 25,
  "unit": "kg",
  "location": "Pantry",
  "cost": 3.50,
  "supplier": "Local Homebrew Shop",
  "lotNumber": "LOT-2024-001",
  "expirationDate": "2025-12-31",
  "notes": "Fresh crop"
}
```

#### Bulk Upsert
```http
POST /api/inventory/bulk
Authorization: Bearer <token>
Content-Type: application/json

{
  "items": [
    { "id": "existing-uuid", "name": "Cascade", "type": "hop", "amount": 100, "unit": "g" },
    { "name": "Centennial", "type": "hop", "amount": 50, "unit": "g" }
  ]
}
```

---

### Profiles

**Base Path**: `/api/profiles`

| Profile Type | List | Default | Create | Get | Update | Delete |
|--------------|------|---------|--------|-----|--------|--------|
| Equipment | GET `/equipment` | GET `/equipment/default` | POST `/equipment` | GET `/equipment/:id` | PUT/PATCH `/equipment/:id` | DELETE `/equipment/:id` |
| Water | GET `/water` | GET `/water/default` | POST `/water` | GET `/water/:id` | PUT/PATCH `/water/:id` | DELETE `/water/:id` |
| Mash | GET `/mash` | GET `/mash/default` | POST `/mash` | GET `/mash/:id` | PUT/PATCH `/mash/:id` | DELETE `/mash/:id` |
| Fermentation | GET `/fermentation` | GET `/fermentation/default` | POST `/fermentation` | GET `/fermentation/:id` | PUT/PATCH `/fermentation/:id` | DELETE `/fermentation/:id` |
| Styles | GET `/styles` | - | POST `/styles` | GET `/styles/:id` | PUT/PATCH `/styles/:id` | DELETE `/styles/:id` |

All endpoints require `Authorization: Bearer <token>`.

#### Equipment Profile
```json
{
  "name": "Standard 20L System",
  "mashTunVolume": 30,
  "boilKettleVolume": 35,
  "evaporationRate": 4,
  "trubLoss": 1.5,
  "grainAbsorption": 0.8,
  "hopAbsorption": 0.5,
  "efficiency": 75,
  "notes": "Standard setup",
  "isDefault": true
}
```

#### Water Profile
```json
{
  "name": "Balanced Profile",
  "calcium": 80,
  "magnesium": 10,
  "sodium": 15,
  "sulfate": 150,
  "chloride": 100,
  "bicarbonate": 120,
  "ph": 5.4,
  "notes": "Good for most ales",
  "isDefault": true
}
```

#### Mash Profile
```json
{
  "name": "Single Infusion",
  "steps": [
    {
      "name": "Saccharification",
      "type": "infusion",
      "stepTemp": 67,
      "stepTime": 60
    }
  ],
  "notes": "Standard single infusion",
  "isDefault": true
}
```

#### Fermentation Profile
```json
{
  "name": "Ale Schedule",
  "steps": [
    {
      "name": "Primary",
      "type": "primary",
      "temperature": 19,
      "duration": 14
    },
    {
      "name": "Dry Hop",
      "type": "secondary",
      "temperature": 18,
      "duration": 3
    }
  ],
  "notes": "Standard ale fermentation",
  "isDefault": true
}
```

#### Style Profile
```json
{
  "name": "American IPA",
  "category": "18",
  "subcategory": "B",
  "ogMin": 1.056,
  "ogMax": 1.070,
  "fgMin": 1.010,
  "fgMax": 1.018,
  "ibuMin": 40,
  "ibuMax": 70,
  "srmMin": 6,
  "srmMax": 14,
  "abvMin": 5.5,
  "abvMax": 7.5,
  "description": "A decidedly hoppy and bitter American ale",
  "aroma": "Prominent to intense hop aroma...",
  "appearance": "Medium gold to light reddish-amber...",
  "flavor": "Hop flavor is medium to high...",
  "mouthfeel": "Medium-light to medium body...",
  "impression": "A smooth, hoppy beer...",
  "examples": ["Stone IPA", "Bell's Two Hearted"],
  "isDefault": false
}
```

---

### Timers

**Base Path**: `/api/timers`

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/` | List timers |
| POST | `/` | Create timer |
| GET | `/:id` | Get timer |
| PUT | `/:id` | Update timer |
| DELETE | `/:id` | Delete timer |
| POST | `/:id/start` | Start timer |
| POST | `/:id/pause` | Pause timer |
| POST | `/:id/complete` | Complete timer |
| POST | `/:id/reset` | Reset timer |

#### List Timers
```http
GET /api/timers?page=1&limit=20&batchId=uuid&recipeId=uuid&deviceId=tilt-123
Authorization: Bearer <token>
```

#### Create Timer
```http
POST /api/timers
Authorization: Bearer <token>
Content-Type: application/json

{
  "batchId": "uuid",
  "recipeId": "uuid",
  "deviceId": "tilt-123",
  "name": "Mash Timer",
  "duration": 3600,
  "autoStart": false,
  "repeat": false
}
```

#### Control Timer
```http
POST /api/timers/:id/start
POST /api/timers/:id/pause
POST /api/timers/:id/complete
POST /api/timers/:id/reset
Authorization: Bearer <token>
```

---

### Styles (BJCP)

**Base Path**: `/api/styles` (Public - no auth required)

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/` | List all BJCP styles |
| GET | `/:code` | Get style by code |

#### List Styles
```http
GET /api/styles?page=1&limit=50&search=ipa&category=18
```

#### Get Style
```http
GET /api/styles/18B
```

**Response**:
```json
{
  "data": {
    "id": "18B",
    "category": "18",
    "subcategory": "B",
    "name": "American IPA",
    "ogMin": 1.056,
    "ogMax": 1.070,
    "fgMin": 1.010,
    "fgMax": 1.018,
    "ibuMin": 40,
    "ibuMax": 70,
    "srmMin": 6,
    "srmMax": 14,
    "abvMin": 5.5,
    "abvMax": 7.5,
    "description": "A decidedly hoppy and bitter American ale...",
    "aroma": "Prominent to intense hop aroma...",
    "appearance": "Medium gold to light reddish-amber...",
    "flavor": "Hop flavor is medium to high...",
    "mouthfeel": "Medium-light to medium body...",
    "impression": "A smooth, hoppy beer...",
    "examples": ["Stone IPA", "Bell's Two Hearted Ale"]
  }
}
```

---

### Webhooks

**Base Path**: `/api/webhooks`

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/` | List webhooks |
| POST | `/` | Create webhook |
| GET | `/:id` | Get webhook |
| PATCH | `/:id` | Update webhook |
| DELETE | `/:id` | Delete webhook |
| POST | `/:id/test` | Test webhook |
| GET | `/:id/deliveries` | List delivery history |

#### Create Webhook
```http
POST /api/webhooks
Authorization: Bearer <token>
Content-Type: application/json

{
  "name": "Batch Notifications",
  "url": "https://myapp.com/webhooks/brewcraft",
  "events": ["batch.created", "batch.completed", "fermentation.alert"],
  "enabled": true
}
```

**Response**: Includes `secret` (only shown on creation)

#### Test Webhook
```http
POST /api/webhooks/:id/test
Authorization: Bearer <token>
```

**Response (200)**:
```json
{
  "data": {
    "success": true,
    "responseCode": 200
  }
}
```

#### Delivery History
```http
GET /api/webhooks/:id/deliveries?page=1&limit=20&status=failed
Authorization: Bearer <token>
```

---

## Webhook System

### Event Types
| Event | Trigger |
|-------|---------|
| `recipe.created` | New recipe created |
| `recipe.updated` | Recipe modified |
| `recipe.deleted` | Recipe deleted |
| `batch.created` | New batch created |
| `batch.updated` | Batch modified |
| `batch.deleted` | Batch deleted |
| `batch.completed` | Batch status → completed |
| `inventory.changed` | Inventory item created/updated/deleted |
| `fermentation.measurement` | New fermentation measurement |
| `fermentation.alert` | Alert condition detected |
| `timer.started` | Timer started |
| `timer.paused` | Timer paused |
| `timer.completed` | Timer completed |

### Payload Format
```json
{
  "id": "event-uuid",
  "type": "batch.completed",
  "timestamp": "2024-02-20T15:30:00.000Z",
  "data": {
    "id": "batch-uuid",
    "name": "Batch #1 - American IPA",
    "status": "completed",
    "recipeId": "recipe-uuid"
  }
}
```

### HMAC Signature Validation
Each delivery includes `X-Webhook-Signature` header:
```
X-Webhook-Signature: sha256=<hex-encoded-hmac>
```

**Verification** (Node.js example):
```javascript
const crypto = require('crypto');

function verifySignature(payload, signature, secret) {
  const expected = 'sha256=' + crypto
    .createHmac('sha256', secret)
    .update(payload)
    .digest('hex');
  return crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected));
}
```

**Headers Sent**:
| Header | Description |
|--------|-------------|
| `X-Webhook-Id` | Webhook UUID |
| `X-Webhook-Event` | Event type |
| `X-Webhook-Signature` | HMAC-SHA256 signature |
| `X-Webhook-Timestamp` | Unix timestamp (ms) |
| `X-Idempotency-Key` | Unique key for deduplication |
| `User-Agent` | `BrewCraft-Webhooks/1.0` |

### Retry Policy
- **Max Retries**: 5 (configurable via `WEBHOOK_MAX_RETRIES`)
- **Backoff**: Exponential with jitter
  - Base delay: 1 second (`WEBHOOK_BASE_DELAY_MS`)
  - Max delay: 5 minutes (`WEBHOOK_MAX_DELAY_MS`)
- **Failure Threshold**: 10 consecutive failures → auto-disable webhook

### SSRF Protection
- URLs validated against private IP ranges (RFC 1918, loopback, link-local)
- DNS resolution checked before delivery
- Redirects followed but re-validated at each hop
- Maximum 10 second timeout per request

### Delivery History
Each delivery record contains:
```json
{
  "id": "delivery-uuid",
  "webhookId": "webhook-uuid",
  "eventId": "event-uuid",
  "url": "https://target.com/webhook",
  "payload": "{...}",
  "signature": "sha256=...",
  "status": "success",
  "attempt": 1,
  "responseCode": 200,
  "responseBody": "OK",
  "error": null,
  "createdAt": "2024-02-20T15:30:00.000Z",
  "completedAt": "2024-02-20T15:30:01.000Z"
}
```

---

## Examples

### Complete Brew Session

#### 1. Register & Login
```bash
# Register
curl -X POST http://localhost:3000/api/auth/register \
  -H "Content-Type: application/json" \
  -d '{"email":"brewer@example.com","password":"securepass123","name":"John"}'

# Login
curl -X POST http://localhost:3000/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"brewer@example.com","password":"securepass123"}'
# Save token from response
TOKEN="eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
```

#### 2. Create Recipe
```bash
curl -X POST http://localhost:3000/api/recipes \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "name": "West Coast IPA",
    "styleId": "21A",
    "batchSize": 20,
    "boilSize": 25,
    "boilTime": 60,
    "efficiency": 75,
    "ingredients": [
      {"name": "2-Row", "type": "grain", "amount": 4.5, "unit": "kg", "color": 3},
      {"name": "Crystal 40L", "type": "grain", "amount": 0.5, "unit": "kg", "color": 40},
      {"name": "Cascade", "type": "hop", "amount": 30, "unit": "g", "time": 60, "alphaAcid": 5.5},
      {"name": "Centennial", "type": "hop", "amount": 20, "unit": "g", "time": 15, "alphaAcid": 9.5},
      {"name": "Cascade", "type": "hop", "amount": 30, "unit": "g", "time": 0, "alphaAcid": 5.5},
      {"name": "US-05", "type": "yeast", "amount": 1, "unit": "packet"}
    ],
    "mashSteps": [
      {"name": "Mash", "type": "infusion", "stepTemp": 66, "stepTime": 60}
    ],
    "fermentationSteps": [
      {"name": "Primary", "type": "primary", "temperature": 18, "duration": 14}
    ]
  }'
```

#### 3. Create Batch
```bash
curl -X POST http://localhost:3000/api/batches \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "recipeId": "recipe-uuid-from-step-2",
    "name": "West Coast IPA - Batch #1",
    "status": "brewing",
    "brewDate": "2024-02-15"
  }'
# Save batch ID
BATCH_ID="batch-uuid-from-response"
```

#### 4. Add Inventory & Deduct
```bash
# Add grain to inventory
curl -X POST http://localhost:3000/api/inventory \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"name":"2-Row","type":"grain","amount":5,"unit":"kg","location":"Pantry"}'

# Deduct from inventory after brewing
curl -X POST http://localhost:3000/api/batches/$BATCH_ID/deduct-inventory \
  -H "Authorization: Bearer $TOKEN"
```

#### 5. Log Fermentation
```bash
curl -X POST http://localhost:3000/api/batches/$BATCH_ID/measurements \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"date":"2024-02-16T10:00:00Z","gravity":1.052,"temperature":18,"ph":4.3}'

curl -X POST http://localhost:3000/api/batches/$BATCH_ID/measurements \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"date":"2024-02-20T10:00:00Z","gravity":1.012,"temperature":18,"ph":4.2}'
```

#### 6. Complete Batch
```bash
curl -X PATCH http://localhost:3000/api/batches/$BATCH_ID \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"status":"completed","actualOg":1.052,"actualFg":1.012,"actualAbv":5.25,"volume":19}'
```

#### 7. Create Webhook for Notifications
```bash
curl -X POST http://localhost:3000/api/webhooks \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "name": "Slack Notifications",
    "url": "https://hooks.slack.com/services/XXX/YYY/ZZZ",
    "events": ["batch.completed", "fermentation.alert"],
    "enabled": true
  }'
```

---

### Error Handling Example
```bash
curl -X GET http://localhost:3000/api/recipes/invalid-uuid \
  -H "Authorization: Bearer $TOKEN"

# Response (404)
{
  "code": "NOT_FOUND",
  "message": "Recipe not found",
  "statusCode": 404
}
```

---

### Pagination Example
```bash
# First page
curl -X GET "http://localhost:3000/api/recipes?page=1&limit=10&sortBy=name&sortOrder=asc" \
  -H "Authorization: Bearer $TOKEN"

# Response
{
  "data": [...],
  "meta": {
    "page": 1,
    "limit": 10,
    "total": 47,
    "totalPages": 5
  }
}
```

---

## OpenAPI/Swagger

Interactive API documentation available at:
- **Development**: `http://localhost:3000/api-docs`
- **Production**: `https://api.brewcraft.app/api-docs`

The OpenAPI 3.0 specification is served from `/api/swagger.yaml` and rendered via Swagger UI.

### Using the Swagger UI
1. Navigate to `/api-docs`
2. Click "Authorize" button
3. Enter JWT token: `Bearer <your-token>`
4. Execute endpoints directly from the UI

### Generating Client SDKs
```bash
# Using openapi-generator
npx @openapitools/openapi-generator-cli generate \
  -i http://localhost:3000/swagger.yaml \
  -g typescript-axios \
  -o ./generated-client
```

---

## Additional Notes

### Idempotency
POST endpoints support `Idempotency-Key` header for safe retries:
```http
POST /api/recipes
Idempotency-Key: unique-key-per-operation
Authorization: Bearer <token>
```

### Conditional Requests
Timer updates support `If-Match` header for optimistic locking:
```http
PUT /api/timers/:id
If-Match: "2024-02-20T15:30:00.000Z"
Authorization: Bearer <token>
```

### Health Check
```http
GET /health
```
Response:
```json
{
  "status": "ok",
  "timestamp": "2024-02-20T15:30:00.000Z"
}
```

### Content Type
All requests/responses use `application/json` unless otherwise noted (file uploads use `multipart/form-data`, exports return appropriate mime types).

### Date Format
All timestamps use ISO 8601 format: `YYYY-MM-DDTHH:mm:ss.sssZ`

### Units
- Volume: Liters (L)
- Weight: Kilograms (kg) / Grams (g)
- Temperature: Celsius (°C)
- Time: Minutes (min) / Seconds (s)
- Gravity: Specific gravity (1.000)
- Color: SRM / EBC
- Bitterness: IBU
- Alcohol: ABV (%)
