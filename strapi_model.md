# **Analisis Model Strapi Member Authentication**

Strapi memiliki model autentikasi dan manajemen anggota yang cukup baik untuk dijadikan referensi pengembangan **SaCMS**, khususnya untuk sistem multi-tenant, manajemen pengguna, hak akses, dan autentikasi API.

Menurut saya, hal terpenting bukan sekadar meniru halaman login Strapi, tetapi memahami bagaimana Strapi memisahkan:

1. **User / Member** – identitas pengguna.
2. **Authentication** – proses membuktikan identitas pengguna.
3. **Role** – menentukan hak akses pengguna.
4. **Permission** – menentukan tindakan yang boleh dilakukan.
5. **Organization / Tenant** – menentukan ruang lingkup data yang boleh diakses.

Pemisahan tersebut penting agar satu akun bisa memiliki akses berbeda pada beberapa website atau organisasi tanpa harus membuat akun baru.

## **1. Bagaimana model Strapi bekerja?**

Strapi 5 memisahkan dua jenis pengguna.

**A. Admin Users (pengelola sistem)**

**Admin RBAC**

Pengguna yang mengelola dashboard Strapi.

Contoh:

- Super Admin
- Administrator
- Editor
- Author

Hak akses dikendalikan melalui RBAC.

**B. Users & Permissions (pengguna aplikasi)**

**End Users**

Pengguna yang login melalui website atau aplikasi frontend.

Contoh:

- Member
- Customer
- Contributor
- Pengguna terdaftar

Memiliki autentikasi JWT dan role-based access control.

Kedua sistem tersebut berbeda. Admin RBAC tidak sama dengan Users & Permissions.&#x20;

[image](https://www.google.com/s2/favicons?domain=https://docs.strapi.io&sz=32)

Strapi 5 Documentation+2

## **2. Struktur database Strapi**

Secara konseptual, model Users & Permissions menggunakan struktur seperti ini:

\#chatgpt-mermaid-\_r_7s\_{font-family:-apple-system-body,ui-sans-serif,-apple-system,system-ui,"Segoe UI",Helvetica,"Apple Color Emoji",Arial,sans-serif,"Segoe UI Emoji","Segoe UI Symbol";font-size:16px;fill:rgb(13, 13, 13);}@keyframes edge-animation-frame{from{stroke-dashoffset:0;}}@keyframes dash{to{stroke-dashoffset:0;}}#chatgpt-mermaid-\_r_7s\_ .edge-animation-slow{stroke-dasharray:9,5!important;stroke-dashoffset:900;animation:dash 50s linear infinite;stroke-linecap:round;}#chatgpt-mermaid-\_r_7s\_ .edge-animation-fast{stroke-dasharray:9,5!important;stroke-dashoffset:900;animation:dash 20s linear infinite;stroke-linecap:round;}#chatgpt-mermaid-\_r_7s\_ .error-icon{fill:rgb(243, 243, 243);}#chatgpt-mermaid-\_r_7s\_ .error-text{fill:rgb(13, 13, 13);stroke:rgb(13, 13, 13);}#chatgpt-mermaid-\_r_7s\_ .edge-thickness-normal{stroke-width:1px;}#chatgpt-mermaid-\_r_7s\_ .edge-thickness-thick{stroke-width:3.5px;}#chatgpt-mermaid-\_r_7s\_ .edge-pattern-solid{stroke-dasharray:0;}#chatgpt-mermaid-\_r_7s\_ .edge-thickness-invisible{stroke-width:0;fill:none;}#chatgpt-mermaid-\_r_7s\_ .edge-pattern-dashed{stroke-dasharray:3;}#chatgpt-mermaid-\_r_7s\_ .edge-pattern-dotted{stroke-dasharray:2;}#chatgpt-mermaid-\_r_7s\_ .marker{fill:rgb(143, 143, 143);stroke:rgb(143, 143, 143);}#chatgpt-mermaid-\_r_7s\_ .marker.cross{stroke:rgb(143, 143, 143);}#chatgpt-mermaid-\_r_7s\_ svg{font-family:-apple-system-body,ui-sans-serif,-apple-system,system-ui,"Segoe UI",Helvetica,"Apple Color Emoji",Arial,sans-serif,"Segoe UI Emoji","Segoe UI Symbol";font-size:16px;}#chatgpt-mermaid-\_r_7s\_ p{margin:0;}#chatgpt-mermaid-\_r_7s\_ .entityBox{fill:rgb(222, 234, 251);stroke:rgb(83, 154, 248);}#chatgpt-mermaid-\_r_7s\_ .relationshipLabelBox{fill:rgb(243, 243, 243);opacity:0.7;background-color:rgb(243, 243, 243);}#chatgpt-mermaid-\_r_7s\_ .relationshipLabelBox rect{opacity:0.5;}#chatgpt-mermaid-\_r_7s\_ .labelBkg{background-color:rgba(243, 243, 243, 0.5);}#chatgpt-mermaid-\_r_7s\_ .edgeLabel{background-color:rgb(252, 252, 252);}#chatgpt-mermaid-\_r_7s\_ .edgeLabel .label rect{fill:rgb(252, 252, 252);}#chatgpt-mermaid-\_r_7s\_ .edgeLabel .label text{fill:rgb(13, 13, 13);}#chatgpt-mermaid-\_r_7s\_ .edgeLabel .label{fill:rgb(83, 154, 248);font-size:14px;}#chatgpt-mermaid-\_r_7s\_ .label{font-family:-apple-system-body,ui-sans-serif,-apple-system,system-ui,"Segoe UI",Helvetica,"Apple Color Emoji",Arial,sans-serif,"Segoe UI Emoji","Segoe UI Symbol";color:rgb(13, 13, 13);}#chatgpt-mermaid-\_r_7s\_ .edge-pattern-dashed{stroke-dasharray:8,8;}#chatgpt-mermaid-\_r_7s\_ .node rect,#chatgpt-mermaid-\_r_7s\_ .node circle,#chatgpt-mermaid-\_r_7s\_ .node ellipse,#chatgpt-mermaid-\_r_7s\_ .node polygon{fill:rgb(222, 234, 251);stroke:rgb(83, 154, 248);stroke-width:1px;}#chatgpt-mermaid-\_r_7s\_ .relationshipLine{stroke:rgb(143, 143, 143);stroke-width:1px;fill:none;}#chatgpt-mermaid-\_r_7s\_ .marker{fill:none!important;stroke:rgb(143, 143, 143)!important;stroke-width:1;}#chatgpt-mermaid-\_r_7s\_ [data-look=neo].labelBkg{background-color:rgba(243, 243, 243, 0.5);}#chatgpt-mermaid-\_r_7s\_ .node .neo-node{stroke:rgb(83, 154, 248);}#chatgpt-mermaid-\_r_7s\_ [data-look="neo"].node rect,#chatgpt-mermaid-\_r_7s\_ [data-look="neo"].cluster rect,#chatgpt-mermaid-\_r_7s\_ [data-look="neo"].node polygon{stroke:url(#chatgpt-mermaid-\_r_7s\_-gradient);filter:drop-shadow( 1px 2px 2px rgba(185,185,185,1));}#chatgpt-mermaid-\_r_7s\_ [data-look="neo"].swimlane.cluster rect{filter:none;}#chatgpt-mermaid-\_r_7s\_ [data-look="neo"].node path{stroke:url(#chatgpt-mermaid-\_r_7s\_-gradient);stroke-width:1px;}#chatgpt-mermaid-\_r_7s\_ [data-look="neo"].node .outer-path{filter:drop-shadow( 1px 2px 2px rgba(185,185,185,1));}#chatgpt-mermaid-\_r_7s\_ [data-look="neo"].node .neo-line path{stroke:rgb(83, 154, 248);filter:none;}#chatgpt-mermaid-\_r_7s\_ [data-look="neo"].node circle{stroke:url(#chatgpt-mermaid-\_r_7s\_-gradient);filter:drop-shadow( 1px 2px 2px rgba(185,185,185,1));}#chatgpt-mermaid-\_r_7s\_ [data-look="neo"].node circle .state-start{fill:#000000;}#chatgpt-mermaid-\_r_7s\_ [data-look="neo"].icon-shape .icon{fill:url(#chatgpt-mermaid-\_r_7s\_-gradient);filter:drop-shadow( 1px 2px 2px rgba(185,185,185,1));}#chatgpt-mermaid-\_r_7s\_ [data-look="neo"].icon-shape .icon-neo path{stroke:url(#chatgpt-mermaid-\_r_7s\_-gradient);filter:drop-shadow( 1px 2px 2px rgba(185,185,185,1));}#chatgpt-mermaid-\_r_7s\_ :root{--mermaid-font-family:-apple-system-body,ui-sans-serif,-apple-system,system-ui,"Segoe UI",Helvetica,"Apple Color Emoji",Arial,sans-serif,"Segoe UI Emoji","Segoe UI Symbol";}USERintidPKstringusernamestringemailstringpasswordbooleanconfirmedbooleanblockedintrole_idFKROLEintidPKstringnamestringtypestringdescriptionPERMISSIONintidPKstringactionstringsubjectintrole_idFKassignedcontains

Catatan: diagram ini merupakan penyederhanaan konseptual, bukan representasi lengkap tabel internal Strapi.

Field penting pada User:

| Field     | Fungsi                |
| --------- | --------------------- |
| username  | Nama pengguna         |
| email     | Identitas login       |
| password  | Password yang di-hash |
| confirmed | Status konfirmasi     |
| blocked   | Status pemblokiran    |
| role      | Role pengguna         |

Role memiliki kumpulan permission yang menentukan tindakan yang diperbolehkan.

Strapi menyediakan role bawaan `Authenticated` dan `Public`.&#x20;

[image](https://www.google.com/s2/favicons?domain=https://docs.strapi.io&sz=32)

Strapi 5 Documentation+1

## **3. Alur autentikasi Strapi**

**User Login**

Email / Username + Password

**Authentication Service**

Validasi identitas dan password

**Generate JWT**

**Permission Middleware**

Periksa role dan permission

Authorized

**API dapat diakses**

Endpoint standar Strapi:

| Endpoint                         | Fungsi          |
| -------------------------------- | --------------- |
| `POST /api/auth/local`           | Login           |
| `POST /api/auth/local/register`  | Registrasi      |
| `GET /api/users/me`              | Profil pengguna |
| `POST /api/auth/forgot-password` | Lupa password   |
| `POST /api/auth/reset-password`  | Reset password  |
| `POST /api/auth/refresh`         | Refresh token   |

Strapi 5 juga mendukung pengelolaan sesi dan pencabutan sesi ketika menggunakan mode JWT refresh.&#x20;

[image](https://www.google.com/s2/favicons?domain=https://docs-v5.strapi.io&sz=32)

Strapi 5 Documentation+1

## **4. Kelebihan dan kekurangan Strapi**

| Aspek                       | Analisis                    |
| --------------------------- | --------------------------- |
| Authentication              | Sangat baik                 |
| JWT                         | Tersedia                    |
| Email verification          | Tersedia                    |
| Google OAuth                | Tersedia melalui provider   |
| Password recovery           | Tersedia                    |
| Role management             | Baik                        |
| Permission management       | Baik                        |
| Multi-tenant                | Perlu pengembangan tambahan |
| Multi-role per organisasi   | Tidak menjadi model bawaan  |
| Satu akun banyak organisasi | Perlu relasi tambahan       |

**Kekurangan penting:** model standar Users & Permissions Strapi memberikan satu role pada user. Ini kurang fleksibel untuk aplikasi SaaS multi-tenant yang membutuhkan role berbeda di setiap organisasi.

Misalnya, seseorang bisa menjadi Administrator di OPD A, tetapi hanya Editor di OPD B.

## **5. Rekomendasi model untuk SaCMS**

Saya merekomendasikan mengadopsi konsep Strapi, tetapi mengembangkannya menjadi **Membership-Based Authentication**.

Ini lebih cocok untuk arsitektur SaCMS yang mendukung banyak tenant, website, OPD, distrik, dan organisasi.

Struktur yang saya rekomendasikan:

\#chatgpt-mermaid-\_r_8h\_{font-family:-apple-system-body,ui-sans-serif,-apple-system,system-ui,"Segoe UI",Helvetica,"Apple Color Emoji",Arial,sans-serif,"Segoe UI Emoji","Segoe UI Symbol";font-size:16px;fill:rgb(13, 13, 13);}@keyframes edge-animation-frame{from{stroke-dashoffset:0;}}@keyframes dash{to{stroke-dashoffset:0;}}#chatgpt-mermaid-\_r_8h\_ .edge-animation-slow{stroke-dasharray:9,5!important;stroke-dashoffset:900;animation:dash 50s linear infinite;stroke-linecap:round;}#chatgpt-mermaid-\_r_8h\_ .edge-animation-fast{stroke-dasharray:9,5!important;stroke-dashoffset:900;animation:dash 20s linear infinite;stroke-linecap:round;}#chatgpt-mermaid-\_r_8h\_ .error-icon{fill:rgb(243, 243, 243);}#chatgpt-mermaid-\_r_8h\_ .error-text{fill:rgb(13, 13, 13);stroke:rgb(13, 13, 13);}#chatgpt-mermaid-\_r_8h\_ .edge-thickness-normal{stroke-width:1px;}#chatgpt-mermaid-\_r_8h\_ .edge-thickness-thick{stroke-width:3.5px;}#chatgpt-mermaid-\_r_8h\_ .edge-pattern-solid{stroke-dasharray:0;}#chatgpt-mermaid-\_r_8h\_ .edge-thickness-invisible{stroke-width:0;fill:none;}#chatgpt-mermaid-\_r_8h\_ .edge-pattern-dashed{stroke-dasharray:3;}#chatgpt-mermaid-\_r_8h\_ .edge-pattern-dotted{stroke-dasharray:2;}#chatgpt-mermaid-\_r_8h\_ .marker{fill:rgb(143, 143, 143);stroke:rgb(143, 143, 143);}#chatgpt-mermaid-\_r_8h\_ .marker.cross{stroke:rgb(143, 143, 143);}#chatgpt-mermaid-\_r_8h\_ svg{font-family:-apple-system-body,ui-sans-serif,-apple-system,system-ui,"Segoe UI",Helvetica,"Apple Color Emoji",Arial,sans-serif,"Segoe UI Emoji","Segoe UI Symbol";font-size:16px;}#chatgpt-mermaid-\_r_8h\_ p{margin:0;}#chatgpt-mermaid-\_r_8h\_ .entityBox{fill:rgb(222, 234, 251);stroke:rgb(83, 154, 248);}#chatgpt-mermaid-\_r_8h\_ .relationshipLabelBox{fill:rgb(243, 243, 243);opacity:0.7;background-color:rgb(243, 243, 243);}#chatgpt-mermaid-\_r_8h\_ .relationshipLabelBox rect{opacity:0.5;}#chatgpt-mermaid-\_r_8h\_ .labelBkg{background-color:rgba(243, 243, 243, 0.5);}#chatgpt-mermaid-\_r_8h\_ .edgeLabel{background-color:rgb(252, 252, 252);}#chatgpt-mermaid-\_r_8h\_ .edgeLabel .label rect{fill:rgb(252, 252, 252);}#chatgpt-mermaid-\_r_8h\_ .edgeLabel .label text{fill:rgb(13, 13, 13);}#chatgpt-mermaid-\_r_8h\_ .edgeLabel .label{fill:rgb(83, 154, 248);font-size:14px;}#chatgpt-mermaid-\_r_8h\_ .label{font-family:-apple-system-body,ui-sans-serif,-apple-system,system-ui,"Segoe UI",Helvetica,"Apple Color Emoji",Arial,sans-serif,"Segoe UI Emoji","Segoe UI Symbol";color:rgb(13, 13, 13);}#chatgpt-mermaid-\_r_8h\_ .edge-pattern-dashed{stroke-dasharray:8,8;}#chatgpt-mermaid-\_r_8h\_ .node rect,#chatgpt-mermaid-\_r_8h\_ .node circle,#chatgpt-mermaid-\_r_8h\_ .node ellipse,#chatgpt-mermaid-\_r_8h\_ .node polygon{fill:rgb(222, 234, 251);stroke:rgb(83, 154, 248);stroke-width:1px;}#chatgpt-mermaid-\_r_8h\_ .relationshipLine{stroke:rgb(143, 143, 143);stroke-width:1px;fill:none;}#chatgpt-mermaid-\_r_8h\_ .marker{fill:none!important;stroke:rgb(143, 143, 143)!important;stroke-width:1;}#chatgpt-mermaid-\_r_8h\_ [data-look=neo].labelBkg{background-color:rgba(243, 243, 243, 0.5);}#chatgpt-mermaid-\_r_8h\_ .node .neo-node{stroke:rgb(83, 154, 248);}#chatgpt-mermaid-\_r_8h\_ [data-look="neo"].node rect,#chatgpt-mermaid-\_r_8h\_ [data-look="neo"].cluster rect,#chatgpt-mermaid-\_r_8h\_ [data-look="neo"].node polygon{stroke:url(#chatgpt-mermaid-\_r_8h\_-gradient);filter:drop-shadow( 1px 2px 2px rgba(185,185,185,1));}#chatgpt-mermaid-\_r_8h\_ [data-look="neo"].swimlane.cluster rect{filter:none;}#chatgpt-mermaid-\_r_8h\_ [data-look="neo"].node path{stroke:url(#chatgpt-mermaid-\_r_8h\_-gradient);stroke-width:1px;}#chatgpt-mermaid-\_r_8h\_ [data-look="neo"].node .outer-path{filter:drop-shadow( 1px 2px 2px rgba(185,185,185,1));}#chatgpt-mermaid-\_r_8h\_ [data-look="neo"].node .neo-line path{stroke:rgb(83, 154, 248);filter:none;}#chatgpt-mermaid-\_r_8h\_ [data-look="neo"].node circle{stroke:url(#chatgpt-mermaid-\_r_8h\_-gradient);filter:drop-shadow( 1px 2px 2px rgba(185,185,185,1));}#chatgpt-mermaid-\_r_8h\_ [data-look="neo"].node circle .state-start{fill:#000000;}#chatgpt-mermaid-\_r_8h\_ [data-look="neo"].icon-shape .icon{fill:url(#chatgpt-mermaid-\_r_8h\_-gradient);filter:drop-shadow( 1px 2px 2px rgba(185,185,185,1));}#chatgpt-mermaid-\_r_8h\_ [data-look="neo"].icon-shape .icon-neo path{stroke:url(#chatgpt-mermaid-\_r_8h\_-gradient);filter:drop-shadow( 1px 2px 2px rgba(185,185,185,1));}#chatgpt-mermaid-\_r_8h\_ :root{--mermaid-font-family:-apple-system-body,ui-sans-serif,-apple-system,system-ui,"Segoe UI",Helvetica,"Apple Color Emoji",Arial,sans-serif,"Segoe UI Emoji","Segoe UI Symbol";}USERSuuididPKstringnamestringemailstringpassword_hashbooleanemail_verifiedbooleanis_activeMEMBERSuuididPKuuiduser_idFKuuidtenant_idFKstringstatusTENANTSuuididPKstringnamestringslugstringtypeMEMBER_ROLESuuidmember_idFKuuidrole_idFKROLESuuididPKstringnamestringslugROLE_PERMISSIONSuuidrole_idFKuuidpermission_idFKPERMISSIONSuuididPKstringresourcestringactionhascontainsassigneddefinescontainsdefines

### **Contoh implementasi**

Satu pengguna:

`admin@gmail.com`

Mempunyai keanggotaan:

| Tenant               | Role          |
| -------------------- | ------------- |
| SaCMS Global         | Owner         |
| Kabupaten Intan Jaya | Administrator |
| Dinas Kominfo        | Editor        |
| Desa Gerbangsadu     | Contributor   |

Semua menggunakan satu akun dan satu proses login.

Saat berpindah tenant, sistem memeriksa membership dan permission yang berlaku pada tenant tersebut.

## **6. Struktur autentikasi yang ideal**

Saya menyarankan SaCMS memiliki modul berikut:

**Authentication**

- Login / Logout
- Register
- Email verification
- Forgot password
- Reset password
- Google OAuth
- Refresh token
- Session management
- Revoke session

  **Member Management**

- Member list
- Invite member
- Accept invitation
- Suspend member
- Remove member
- Tenant switching

  **Role & Permission**

- Create role
- Edit role
- Assign role
- Resource permissions
- Action permissions
- Custom permissions

  **Security**

- Password hashing
- Rate limiting
- Login attempt protection
- Session expiration
- Audit log
- Tenant isolation

## **7. Kesimpulan**

Rekomendasi

Jangan menyalin seluruh sistem Strapi secara langsung. Ambil konsep autentikasi, JWT, role, permission, dan manajemen sesi, kemudian gunakan membership sebagai penghubung user dengan tenant.

Perbedaan utamanya:

| Strapi                      | SaCMS yang direkomendasikan                                            |
| --------------------------- | ---------------------------------------------------------------------- |
| User → Role                 | User → Member → Tenant                                                 |
| Satu role per user          | Banyak role melalui membership                                         |
| Permission per role         | Permission per role dan tenant                                         |
| Project-centric             | Multi-tenant                                                           |
| Admin dan end-user terpisah | Platform admin dan tenant member terintegrasi dengan batas akses jelas |

Referensi resmi:

- [Strapi 5 – Users & Permissions](https://docs.strapi.io/cms/features/users-permissions?utm_source=chatgpt.com)
- [Strapi 5 – Authentication REST API](https://docs-v5.strapi.io/cms/features/users-permissions/rest-api?utm_source=chatgpt.com)
- [Strapi – Customizing Authentication](https://docs-v5.strapi.io/cms/backend-customization/guides/customizing-users-permissions-plugin-routes?utm_source=chatgpt.com)

**Saran saya:** jadikan sistem ini fondasi SaCMS SDK 2.1.0, sehingga setiap aplikasi yang dibangun melalui SaCMS mendapatkan sistem autentikasi dan manajemen member yang konsisten.

Langkah berikutnya yang paling tepat adalah menganalisis implementasi member auth SaCMS saat ini, lalu membandingkan struktur database, API, SDK, dan MCP tools dengan model yang direkomendasikan di atas.
