"""Genera docs/Guia-Docker-Desarrollador.pdf.

Uso (desde la raíz del repositorio; requiere reportlab y las fuentes DejaVu):
    python3 docs/fuentes/guia-docker.py

Actualice este archivo cada vez que cambien los comandos o los pasos del entorno Docker (ver CLAUDE.md).
No incluya contraseñas, secretos ni datos personales.
"""

from pathlib import Path

from reportlab.lib import colors
from reportlab.lib.enums import TA_CENTER
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import cm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import KeepTogether, PageBreak, Paragraph, Preformatted, SimpleDocTemplate, Spacer, Table, TableStyle

FONTS = Path("/usr/share/fonts/truetype/dejavu")
pdfmetrics.registerFont(TTFont("DV", FONTS / "DejaVuSans.ttf"))
pdfmetrics.registerFont(TTFont("DV-B", FONTS / "DejaVuSans-Bold.ttf"))
pdfmetrics.registerFont(TTFont("DVM", FONTS / "DejaVuSansMono.ttf"))
pdfmetrics.registerFontFamily("DV", normal="DV", bold="DV-B", italic="DV", boldItalic="DV-B")

AZUL = colors.HexColor("#004884")
GRIS = colors.HexColor("#f2f4f7")
BORDE = colors.HexColor("#c9ced6")
TEXTO = colors.HexColor("#222222")

REPO = "https://github.com/Jhoven-Montealegre10/Secretariadeeducacion"
FECHA = "28 de diciembre de 2026"
TITULO_DOC = "Portal SEM Ibagué - Guía Docker para el desarrollador"

S = {
    "titulo": ParagraphStyle("titulo", fontName="DV-B", fontSize=24, leading=30, textColor=AZUL, alignment=TA_CENTER),
    "sub": ParagraphStyle("sub", fontName="DV", fontSize=12, leading=18, textColor=TEXTO, alignment=TA_CENTER),
    "h": ParagraphStyle("h", fontName="DV-B", fontSize=15, leading=20, textColor=AZUL, spaceBefore=14, spaceAfter=6),
    "p": ParagraphStyle("p", fontName="DV", fontSize=9.5, leading=14, textColor=TEXTO, spaceAfter=6),
    "li": ParagraphStyle("li", fontName="DV", fontSize=9.5, leading=14, textColor=TEXTO, leftIndent=12, bulletIndent=2, spaceAfter=3),
    "celda": ParagraphStyle("celda", fontName="DV", fontSize=8.5, leading=11.5, textColor=TEXTO),
    "celda-b": ParagraphStyle("celda-b", fontName="DV-B", fontSize=8.5, leading=11.5, textColor=colors.white),
    "code": ParagraphStyle("code", fontName="DVM", fontSize=8.3, leading=11.5, textColor=TEXTO, leftIndent=8),
}


def p(texto):
    return Paragraph(texto, S["p"])


def h(texto):
    return Paragraph(texto, S["h"])


def code(texto):
    return Preformatted(texto.strip("\n"), S["code"])


def li(*items):
    return [Paragraph(t, S["li"], bulletText="•") for t in items]


def c(texto):
    """Celda con el comando o valor en monoespaciado."""
    return f'<font face="DVM">{texto}</font>'


def tabla(filas, anchos, encabezado=True):
    datos = []
    for i, fila in enumerate(filas):
        estilo = S["celda-b"] if encabezado and i == 0 else S["celda"]
        datos.append([Paragraph(x, estilo) for x in fila])
    t = Table(datos, colWidths=anchos)
    estilos = [
        ("GRID", (0, 0), (-1, -1), 0.5, BORDE),
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ("TOPPADDING", (0, 0), (-1, -1), 4),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
        ("ROWBACKGROUNDS", (0, 1 if encabezado else 0), (-1, -1), [colors.white, GRIS]),
    ]
    if encabezado:
        estilos.append(("BACKGROUND", (0, 0), (-1, 0), AZUL))
    t.setStyle(TableStyle(estilos))
    return t


def pie(canvas, doc):
    canvas.saveState()
    ancho, alto = A4
    canvas.setStrokeColor(TEXTO)
    canvas.setLineWidth(0.6)
    canvas.line(2 * cm, alto - 1.5 * cm, ancho - 2 * cm, alto - 1.5 * cm)
    canvas.setFont("DV", 7.5)
    canvas.setFillColor(colors.HexColor("#666666"))
    canvas.drawString(2 * cm, 1.2 * cm, TITULO_DOC)
    canvas.drawRightString(ancho - 2 * cm, 1.2 * cm, f"Página {doc.page}")
    canvas.restoreState()


def contenido():
    ancho = A4[0] - 4 * cm
    e = []

    # ------------------------------------------------------------ Portada
    e += [Spacer(1, 3.2 * cm), Paragraph("Portal web de la Secretaría de<br/>Educación Municipal de Ibagué", S["titulo"]), Spacer(1, 0.7 * cm)]
    e += [Paragraph("Guía para el desarrollador<br/>Entorno Docker de desarrollo en el VPS", S["sub"]), Spacer(1, 1 * cm)]
    e.append(
        tabla(
            [
                ["Repositorio", f'<link href="{REPO}"><font color="#3366cc"><u>{REPO.removeprefix("https://")}</u></font></link>'],
                ["Rama", "main"],
                ["Fecha", FECHA],
                ["Alcance", "Solo desarrollo y pruebas. No es el despliegue de producción."],
                ["Clasificación", "Uso interno. No contiene contraseñas ni secretos."],
            ],
            [3.6 * cm, ancho - 3.6 * cm],
            encabezado=False,
        )
    )
    e += [Spacer(1, 0.8 * cm)]
    e.append(
        p(
            "<b>Novedad de esta versión:</b> el entorno Docker se mantiene al día solo. Después de cada cambio en "
            f"<b>main</b> basta con {c('make actualizar')}: trae el código, reconstruye las imágenes, aplica las "
            f"migraciones y reinicia el portal, sin borrar datos. {c('make up')} también reconstruye si el código cambió."
        )
    )
    e.append(
        p(
            "En cada cambio, GitHub construye y prueba este mismo entorno con los comandos de esta guía (job "
            f"<b>docker</b> de la CI): {c('make init')}, portal respondiendo, {c('make check')}, {c('make test-unit')} y "
            f"{c('make test-integration')}. Si un cambio deja Docker desactualizado, la CI lo marca en rojo."
        )
    )
    e.append(PageBreak())

    # ------------------------------------------------------------ 1. Actualizar
    e.append(h("1. Actualizar cuando hay cambios nuevos"))
    e.append(p("Cada vez que se publiquen cambios en main, en la carpeta del proyecto:"))
    e.append(code("make actualizar"))
    e.append(Spacer(1, 4))
    e.append(p("Ese único comando hace, en orden:"))
    e += li(
        f"{c('git pull --ff-only origin main')}: trae los cambios. Solo avanza: si usted tiene cambios locales sin "
        "subir que choquen, se detiene sin mezclar ni borrar nada.",
        "Reconstruye la imagen del portal y la de pruebas con el código y las dependencias nuevas (con la caché de "
        "Docker tarda segundos si no cambió nada).",
        "Crea los secretos de desarrollo que falten (nunca cambia los que ya existen) y corrige sus permisos.",
        "Aplica las migraciones pendientes de la base de datos y reinicia el portal.",
        f"Muestra el estado de los contenedores ({c('make ps')}).",
    )
    e.append(p("La base de datos y los archivos subidos se conservan. Para otra rama: " + c("make actualizar BRANCH=nombre-de-la-rama") + "."))
    e.append(
        p(
            f"Si prefiere hacerlo a mano: {c('git pull origin main')} y luego {c('make up')}. {c('make up')} ya "
            "reconstruye la imagen cuando cambió el código, así que nunca arranca una versión vieja."
        )
    )

    # ------------------------------------------------------------ 2. Copias locales
    e.append(h("2. Si tenía copias propias de los archivos de Docker"))
    e.append(
        p(
            "Si ya tenía su propio Dockerfile, docker-compose.yml, .dockerignore o Makefile sin subir, al bajar los "
            "cambios Git se detiene con este error:"
        )
    )
    e.append(code("error: The following untracked working tree files would be overwritten by merge"))
    e.append(Spacer(1, 4))
    e.append(p("Renombre los suyos antes de actualizar. Con estos nombres Git ya no los tiene en cuenta:"))
    e.append(
        code(
            """
mv Dockerfile Dockerfile.local
mv docker-compose.yml docker-compose.local.yml
mv .dockerignore .dockerignore.local
mv Makefile ../Makefile.mio      # el Makefile se guarda FUERA del repositorio
"""
        )
    )
    e.append(Spacer(1, 4))
    e.append(
        p(
            "Si había agregado a mano a su .gitignore las líneas Dockerfile, docker-compose.yml, .dockerignore o "
            f"Makefile, deshaga ese cambio local: {c('git checkout -- .gitignore')}"
        )
    )

    # ------------------------------------------------------------ 3. Requisitos
    e.append(h("3. Requisitos en el VPS"))
    e.append(
        tabla(
            [
                ["Herramienta", "Cómo comprobarla"],
                ["Docker con el complemento Compose (versión 2.13 o posterior)", c("docker compose version")],
                ["make", c("make --version")],
                ["git", c("git --version")],
            ],
            [ancho * 0.55, ancho * 0.45],
        )
    )
    e.append(Spacer(1, 6))
    e.append(p("No hace falta instalar Node.js ni PostgreSQL en el VPS: corren dentro de los contenedores."))

    # ------------------------------------------------------------ 4. Primera vez
    e.append(h("4. Primera vez"))
    e.append(
        code(
            f"""
git clone {REPO}.git
cd Secretariadeeducacion
make init           # secretos, base de datos, migraciones, datos iniciales y portal
make create-admin   # crear el primer administrador (pide los datos)
"""
        )
    )
    e.append(Spacer(1, 4))
    e.append(
        p(
            f"{c('make init')} genera las contraseñas de desarrollo en {c('storage/secretos')}. Esa carpeta está fuera "
            "de Git y fuera de la imagen; los contenedores la leen como archivos de solo lectura y solo su usuario "
            "puede abrirla."
        )
    )

    # ------------------------------------------------------------ 5. Comprobar
    e.append(h("5. Comprobar que quedó bien"))
    e.append(
        code(
            """
make ps
curl -s -o /dev/null -w "%{http_code}\\n" http://localhost:3000/health/ready
curl -s -o /dev/null -w "%{http_code}\\n" http://localhost:3000/
curl -s -o /dev/null -w "%{http_code}\\n" http://localhost:3000/admin
make test-unit
"""
        )
    )
    e.append(Spacer(1, 6))
    e.append(
        KeepTogether(
            tabla(
                [
                    ["Comprobación", "Resultado esperado"],
                    [c("make ps"), "db y app en estado healthy"],
                    [c("/health/ready"), "200"],
                    [c("/"), "200"],
                    [c("/admin"), "302 (redirige a /admin/login)"],
                    [c("make test-unit"), "todas las pruebas en verde"],
                ],
                [ancho * 0.4, ancho * 0.6],
            )
        )
    )

    # ------------------------------------------------------------ 6. Túnel
    e.append(h("6. Ver el portal desde su computador"))
    e.append(
        p(
            "El portal y la base de datos solo escuchan dentro del VPS (127.0.0.1), a propósito. En un VPS, Docker abre "
            "los puertos publicados a Internet saltándose el firewall, y la base quedaría expuesta. Desde su equipo "
            "abra un túnel SSH:"
        )
    )
    e.append(code("ssh -L 3000:127.0.0.1:3000 usuario@IP-del-VPS"))
    e.append(Spacer(1, 4))
    e.append(p(f"Mientras el túnel esté abierto, entre en su navegador a {c('http://localhost:3000')}."))

    # ------------------------------------------------------------ 7. Comandos
    e.append(h("7. Comandos del día a día"))
    e.append(
        tabla(
            [
                ["Comando", "Para qué"],
                [c("make actualizar"), "<b>Tras cada cambio en main:</b> traer el código, reconstruir, migrar y reiniciar (conserva los datos)"],
                [c("make up") + " / " + c("make down"), "Levantar (reconstruye si cambió el código) / detener (los datos se conservan)"],
                [c("make migrate"), "Aplicar migraciones nuevas (make up ya lo hace solo)"],
                [c("make logs"), "Ver los registros del portal"],
                [c("make ps"), "Estado de los contenedores"],
                [c("make test-unit"), "Pruebas unitarias (con la imagen actual)"],
                [c("make test-integration"), "Pruebas de integración contra el PostgreSQL del compose (no cambian sus contraseñas)"],
                [c("make check"), "Lint, formato y tipos"],
                [c("make clean"), "Detener y <b>borrar</b> la base y los archivos de desarrollo (empezar de cero)"],
            ],
            [ancho * 0.33, ancho * 0.67],
        )
    )

    # ------------------------------------------------------------ 8. Reglas
    e.append(h("8. Reglas"))
    e += li(
        f"<b>Nunca subir {c('storage/')}</b>: ahí quedan las contraseñas de desarrollo. Git ya lo ignora; no lo fuerce con {c('git add -f')}.",
        f"<b>Variantes personales</b>: si necesita su propia versión, nómbrela {c('Dockerfile.algo')}, "
        f"{c('docker-compose.algo.yml')} o {c('.dockerignore.algo')}. Git la ignora.",
        f"<b>No publicar los puertos a Internet</b>: no cambie los puertos a 0.0.0.0. Si de verdad necesita abrir el "
        f"portal, defina {c('APP_BIND=0.0.0.0')} sabiendo que queda público. La base de datos nunca.",
        f"<b>No cambiar</b> {c('NODE_ENV: development')} en el compose: con production el contenedor se reinicia en bucle.",
        f"<b>Esto no es producción</b>: para publicar el portal se sigue {c('docs/DESPLIEGUE.md')} (Node en el servidor "
        "detrás de Nginx, con HTTPS).",
    )

    # ------------------------------------------------------------ 9. Problemas
    e.append(h("9. Si algo falla"))
    e.append(
        tabla(
            [
                ["Síntoma", "Qué hacer"],
                [
                    c("make actualizar") + " se detiene en git pull",
                    f"Tiene cambios locales que chocan con main. Revise {c('git status')}; guárdelos con {c('git stash')} o en una rama y repita.",
                ],
                ["El portal muestra una versión vieja", f"Use {c('make actualizar')} (o {c('make up')}): reconstruyen la imagen. No use {c('docker compose up')} sin {c('--build')}."],
                [c("docker compose config") + " da error", "Problema de indentación en el YAML: dos espacios por nivel, sin tabuladores."],
                ["app no llega a healthy", f"{c('make logs')} y {c('docker compose logs migrate db-init')}."],
                ["El puerto 5433 o 3000 ya está en uso", f"Use otro: {c('DB_PORT_FORWARD=5434 PORT_FORWARD=3001 make up')}."],
                [c("make init") + " falla al generar secretos", f"Revise que exista {c('storage/')} y que Docker pueda escribir en ella."],
                ["Quiere empezar de cero", f"{c('make clean')} y después {c('make init')}. Borra la base de desarrollo."],
            ],
            [ancho * 0.36, ancho * 0.64],
        )
    )
    e.append(Spacer(1, 8))
    e.append(p("Más detalle: README.md (sección \"Entorno de desarrollo con Docker\"), docs/CALIDAD-Y-PRUEBAS.md y docs/DESPLIEGUE.md."))
    return e


def main():
    salida = Path(__file__).resolve().parents[1] / "Guia-Docker-Desarrollador.pdf"
    doc = SimpleDocTemplate(
        str(salida),
        pagesize=A4,
        leftMargin=2 * cm,
        rightMargin=2 * cm,
        topMargin=2 * cm,
        bottomMargin=2 * cm,
        title=TITULO_DOC,
        author="Equipo del proyecto",
    )
    doc.build(contenido(), onFirstPage=pie, onLaterPages=pie)
    print(f"Generado: {salida}")


if __name__ == "__main__":
    main()
