import os
from pathlib import Path

from telegram import (
    Update,
    InlineKeyboardButton,
    InlineKeyboardMarkup,
    WebAppInfo,
)
from telegram.ext import (
    ApplicationBuilder,
    CommandHandler,
    ContextTypes,
)

BOT_TOKEN = os.getenv("BOT_TOKEN")

APP_URL = "https://nekitlegislations-ai.github.io/matreshka-drop/"

WELCOME_IMAGE = Path(__file__).with_name("welcome.png")


async def start(update: Update, context: ContextTypes.DEFAULT_TYPE):
    keyboard = [
        [
            InlineKeyboardButton(
                "🎮 Играть в Matreshka DROP",
                web_app=WebAppInfo(url=APP_URL),
            )
        ]
    ]

    reply_markup = InlineKeyboardMarkup(keyboard)

    caption = (
        "👑 Добро пожаловать в Matreshka DROP!\n\n"
        "🎁 Тебя ждёт мир подарков, удачи и ярких эмоций!\n\n"
        "💎 Заходи в игру и попробуй свои силы.\n"
        "🦆 Удача уже рядом!\n\n"
        "👇 Нажми кнопку, чтобы начать:"
    )

    if WELCOME_IMAGE.exists():
        with open(WELCOME_IMAGE, "rb") as photo:
            await update.message.reply_photo(
                photo=photo,
                caption=caption,
                reply_markup=reply_markup,
            )
    else:
        await update.message.reply_text(
            caption,
            reply_markup=reply_markup,
        )


async def help_command(update: Update, context: ContextTypes.DEFAULT_TYPE):
    await update.message.reply_text(
        "🎮 Matreshka DROP\n\n"
        "/start — открыть приветствие и игру\n"
        "Нажми кнопку «Играть», чтобы запустить Mini App."
    )


def main():
    if not BOT_TOKEN:
        raise RuntimeError(
            "Не задан BOT_TOKEN. Добавь токен в переменные окружения Render."
        )

    app = ApplicationBuilder().token(BOT_TOKEN).build()

    app.add_handler(CommandHandler("start", start))
    app.add_handler(CommandHandler("help", help_command))

    print("Matreshka DROP bot is running...")
    app.run_polling()


if __name__ == "__main__":
    main()
