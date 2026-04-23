"""
Telegram Bot - Python Translation
نظام نقاط وقنوات
Requirements: pip install python-telegram-bot==20.x
"""

import json
import os
import asyncio
from telegram import (
    Update,
    InlineKeyboardButton,
    InlineKeyboardMarkup,
    ReplyKeyboardMarkup,
    KeyboardButton,
)
from telegram.ext import (
    Application,
    CommandHandler,
    MessageHandler,
    CallbackQueryHandler,
    ContextTypes,
    filters,
)

# ===================== CONFIG =====================
TOKEN = "8255438229:AAFapLzdgsPEFjJe7tLa1iS1k9d3aiUIWx0"
ADMIN = 123456789          # ID الأدمن الرئيسي للإشعارات
DEV = [123456789]          # قائمة IDs المطورين
USERNAME_BOT = "@Alllll_ytbot"
DATA_DIR = "data"

os.makedirs(DATA_DIR, exist_ok=True)

# ===================== HELPERS =====================

def load_user(user_id: int) -> dict:
    path = f"{DATA_DIR}/{user_id}.json"
    if os.path.exists(path):
        with open(path, "r", encoding="utf-8") as f:
            return json.load(f)
    # Default structure
    return {
        "userfild": {
            str(user_id): {
                "coin": 0,
                "invite": 0,
                "channeljoin": [],
                "listorder": [],
                "file": "none",
                "sendcoinid": "",
            }
        },
        "idforsend": ""
    }

def save_user(user_id: int, data: dict):
    path = f"{DATA_DIR}/{user_id}.json"
    with open(path, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=2)

def load_global() -> dict:
    path = f"{DATA_DIR}/user.json"
    if os.path.exists(path):
        with open(path, "r", encoding="utf-8") as f:
            return json.load(f)
    return {"userlist": [], "channellist": [], "setmemberlist": []}

def save_global(data: dict):
    path = f"{DATA_DIR}/user.json"
    with open(path, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=2)

def get_back_inline():
    return InlineKeyboardMarkup([[
        InlineKeyboardButton("• العودة ، 🔙 '", callback_data="panel")
    ]])

def get_back_reply():
    return ReplyKeyboardMarkup(
        [[KeyboardButton("• العودة ، 🔙 '")]],
        resize_keyboard=True
    )

# ===================== CALLBACK QUERY HANDLER =====================

async def callback_handler(update: Update, context: ContextTypes.DEFAULT_TYPE):
    query = update.callback_query
    await query.answer()

    data = query.data
    from_id = query.from_user.id
    chat_id = query.message.chat_id
    message_id = query.message.message_id
    firstname = query.from_user.first_name

    juser = load_user(from_id)
    user_field = juser["userfild"].setdefault(str(from_id), {
        "coin": 0, "invite": 0, "channeljoin": [],
        "listorder": [], "file": "none", "sendcoinid": ""
    })
    global_data = load_global()

    # -------------------- panel --------------------
    if data == "panel":
        coin = user_field.get("coin", 0)
        invite = user_field.get("invite", 0)
        keyboard = InlineKeyboardMarkup([
            [InlineKeyboardButton("قنواتي ، 📍 '", callback_data="mechannel"),
             InlineKeyboardButton("طلباتي ، 🌼 '", callback_data="order")],
            [InlineKeyboardButton("رابطي ، 📻 '", callback_data="member"),
             InlineKeyboardButton("تحويل نقاط ، 📌 '", callback_data="sendcoin")],
        ])
        await query.edit_message_text(
            f"• لوحة التحكم ، 🧩\n\n"
            f"▫️ نقاطك ؛ {coin}\n"
            f"◾️ دعواتك ؛ {invite}",
            reply_markup=keyboard
        )

    # -------------------- mechannel --------------------
    elif data == "mechannel":
        all_channels = user_field.get("channeljoin", [])
        result = ""
        for ch in all_channels:
            result += f"📍 @{ch}\n"

        if result:
            await query.edit_message_text(
                f"- لستةه القنوات التي قمت بالاشتراك فيها ، 💛👇🏿؛\n\n"
                f"{result}\n\n"
                f"• ملاحظة : عند مغادرتك قناة واحدة سوف يتم خصم 2 من نقاطك ' بسبب المغادرة ؛ لذلك وجب التنبيه ، 📂 '",
                reply_markup=get_back_inline()
            )
            await context.bot.send_message(
                chat_id=ADMIN,
                text=f"- هذا ديشوف لقنوات لمشترك بيهن ،\n- [{firstname}](tg://user?id={from_id})  ",
                parse_mode="Markdown",
                disable_web_page_preview=True
            )
        else:
            await query.edit_message_text(
                "- انت لم تقم بالاشتراك في أي قناة من قنوات البوت ياعزيزي ؛ يرجى الاشتراك وتجميع النقاط ومن بعدها الضغط على زر القنوات التي تم الاشتراك فيها ، 🚸 .\n"
                "﹎﹎﹎﹎﹎﹎﹎﹎﹎﹎﹎﹎",
                reply_markup=InlineKeyboardMarkup([[
                    InlineKeyboardButton("• العودة ، 🔙 '", callback_data="panel"),
                    InlineKeyboardButton("- تجميع ، 📻 '", callback_data="takecoin")
                ]])
            )
            await context.bot.send_message(
                chat_id=ADMIN,
                text=f"- هذا ممشترك ولا بقناة ،\n- [{firstname}](tg://user?id={from_id})  ",
                parse_mode="Markdown",
                disable_web_page_preview=True
            )

    # -------------------- order --------------------
    elif data == "order":
        all_orders = user_field.get("listorder", [])
        result = ""
        for item in all_orders:
            result += f"📍 {item}  عضو\n"

        if result:
            await query.edit_message_text(
                f"- لستةه القنوات التي قمت بتمويلها ؛ 🌼👇🏿 '\n\n{result}\n\n﹎﹎﹎﹎﹎﹎﹎﹎﹎﹎﹎﹎",
                reply_markup=get_back_inline()
            )
            await context.bot.send_message(
                chat_id=ADMIN,
                text=f"- هذا ديشوف قنواتة المولهن ،\n- [{firstname}](tg://user?id={from_id})  ",
                parse_mode="Markdown",
                disable_web_page_preview=True
            )
        else:
            coin = user_field.get("coin", 0)
            await query.edit_message_text(
                f"- عذرا ياعزيزي انت لم تقم بتمويل أي قناة من قنواتك ؛ لانك لا تمتلك النقاط او تمتلك ولكنك لم تقم بالتمويل .. اذا كانت لديك نقاط كافية لشراء الاعضاء اضغط على الزر الموجود بالاسفل ، 🇮🇶 ' \n﹎﹎﹎﹎﹎﹎﹎﹎﹎﹎﹎﹎",
                reply_markup=InlineKeyboardMarkup([[
                    InlineKeyboardButton("• العودة ، 🔙 '", callback_data="panel"),
                    InlineKeyboardButton("- شراء الاعضاء ، 💸 '", callback_data="takemember")
                ]])
            )
            await context.bot.send_message(
                chat_id=ADMIN,
                text=f"- هذا ممول ولا قناه ويدوس ،\n- [{firstname}](tg://user?id={from_id})  ",
                parse_mode="Markdown",
                disable_web_page_preview=True
            )

    # -------------------- member --------------------
    elif data == "member":
        invite = user_field.get("invite", 0)
        coin = user_field.get("coin", 0)
        await context.bot.send_message(
            chat_id=chat_id,
            text=(
                f"- بوت زيادة الاعضاء للقنوات ، ⚖ !\n\n"
                f"- يمكنك جمع النقاط وزيادة اعضاء قناتك اعضاء حقيقيين من خلال البوت باليوم 500 عضو واكثر وكلشي مضمون ، 📻 !\n\n"
                f"- قم بالدخول الى البوت من خلال الرابط التالي لا تقم بتفويت هذه الفرصةه العظيمةه ، 👇🏿♥️ ؛\n"
                f"https://t.me/{USERNAME_BOT}?start={from_id}"
            )
        )
        await context.bot.send_message(
            chat_id=chat_id,
            text=(
                f"- قم بمشاركةه الرابط الذي في الاعلى واحصل على النقاط بكل سهولة ؛ دون الاشتراك في القنوات قم بارسال رابطك الى جميع المجموعات والقنوات واحصل على النقاط ، 🐬 !\n\n"
                f"• عدد النقاط الخاصةه بك ؛ {coin}\n"
                f"• عدد الذين قامو بالدخول الى رابطك ؛ {invite}"
            ),
            reply_markup=get_back_inline()
        )
        await context.bot.send_message(
            chat_id=ADMIN,
            text=f"- هذا داس ع رابط ،\n- [{firstname}](tg://user?id={from_id})  ",
            parse_mode="Markdown",
            disable_web_page_preview=True
        )

    # -------------------- sendcoin --------------------
    elif data == "sendcoin":
        await query.edit_message_text(
            "- لارسال النقاط الى مستخدم اخر يجب ان يكون المستخدم مشترك في البوت وبعدها قم بارسال ايدي المستخدم لارسال النقاط اليه ، 📌 !\n\n"
            "- او قم بأرسال توجيه رسالة من رسائل المستخدم الذي تريد ارسال النقاط اليه الى البوت ، 💬 '\n"
            "﹎﹎﹎﹎﹎﹎﹎﹎﹎﹎﹎﹎",
            reply_markup=get_back_inline()
        )
        await context.bot.send_message(
            chat_id=ADMIN,
            text=f"- هذا ديدز نقاط ،\n- [{firstname}](tg://user?id={from_id})  ",
            parse_mode="Markdown",
            disable_web_page_preview=True
        )
        user_field["file"] = "sendcoin"
        save_user(from_id, juser)

# ===================== MESSAGE HANDLER =====================

async def message_handler(update: Update, context: ContextTypes.DEFAULT_TYPE):
    msg = update.message
    if not msg:
        return

    from_id = msg.from_user.id
    chat_id = msg.chat_id
    message_id = msg.message_id
    firstname = msg.from_user.first_name
    username = msg.from_user.username or ""
    text_message = msg.text or ""
    # Fix for PTB v20+ - forward_from moved to forward_origin
    _fo = msg.forward_origin
    if _fo and hasattr(_fo, "sender_user") and _fo.sender_user:
        forward_from = _fo.sender_user
    else:
        forward_from = None

    juser = load_user(from_id)
    user_field = juser["userfild"].setdefault(str(from_id), {
        "coin": 0, "invite": 0, "channeljoin": [],
        "listorder": [], "file": "none", "sendcoinid": ""
    })
    current_file = user_field.get("file", "none")
    global_data = load_global()

    # -------------------- /start --------------------
    if text_message.startswith("/start"):
        args = text_message.split(" ")
        referrer_id = args[1] if len(args) > 1 else None

        # Register user
        if from_id not in global_data["userlist"]:
            global_data["userlist"].append(from_id)
            save_global(global_data)

        # Referral reward
        if referrer_id and referrer_id.isdigit() and int(referrer_id) != from_id:
            ref_id = int(referrer_id)
            ref_data = load_user(ref_id)
            ref_field = ref_data["userfild"].setdefault(str(ref_id), {
                "coin": 0, "invite": 0, "channeljoin": [],
                "listorder": [], "file": "none", "sendcoinid": ""
            })
            ref_field["coin"] = ref_field.get("coin", 0) + 1
            ref_field["invite"] = ref_field.get("invite", 0) + 1
            save_user(ref_id, ref_data)

        keyboard = ReplyKeyboardMarkup([
            ["- قنواتي ، 📍 '", "- طلباتي ، 🌼 '"],
            ["- رابطي ، 📻 '", "- تحويل نقاط ، 📌 '"],
            ["- الاعضاء ، ⚖ '", "- توجيه للكل ، 🧜‍♂ '"],
            ["- ارسال نقاط ، 🕊 '", "- حذف قناة ، 📛 '"],
            ["- عرض القنوات ، 🔱 '", "📍 نقاط للكل"],
        ], resize_keyboard=True)

        await msg.reply_text(
            f"- اهلا بك ؛ {firstname} في بوت زيادة الاعضاء ، 🌸 !\n"
            "﹎﹎﹎﹎﹎﹎﹎﹎﹎﹎﹎﹎",
            reply_markup=keyboard
        )
        return

    # -------------------- sendcoin state --------------------
    if current_file == "sendcoin":
        coin = user_field.get("coin", 0)

        if forward_from:
            fwd_id = forward_from.id
            fwd_name = forward_from.first_name
            fwd_username = forward_from.username or ""

            if fwd_id != from_id:
                await msg.reply_text(
                    f"• تم العثور على المستخدم معلومات المستخدم ، 💚👇🏿؛\n\n"
                    f"▫️ الاسم ؛ {fwd_name}\n"
                    f"◾️ المعرف ؛ @{fwd_username}\n"
                    f"▫️ الايدي ؛  {fwd_id}\n\n"
                    f"- الان قم بارسال العدد الذي تريد تحويله الى المستخدم ،\n"
                    f"- عدد النقاط الخاصةه بك ؛ {coin} ",
                    reply_markup=get_back_inline()
                )
                user_field["file"] = "setsendcoin"
                user_field["sendcoinid"] = str(fwd_id)
                save_user(from_id, juser)
            else:
                await msg.reply_text(
                    "• لا يمكن ارسال نقاطك الى نفسك ياعزيزي ؛ ارسل ايدي المستخدم فقط ، 🌟 !",
                    reply_markup=get_back_inline()
                )
            return

        # Typed user ID
        if text_message != str(from_id) and text_message.isdigit():
            try:
                member = await context.bot.get_chat_member(int(text_message), int(text_message))
                name = member.user.first_name
                uname = member.user.username or ""
                uid = member.user.id
                await msg.reply_text(
                    f"• تم العثور على المستخدم معلومات المستخدم ، 💚👇🏿؛\n\n"
                    f"▫️ الاسم ؛ {name}\n"
                    f"◾️ المعرف ؛ @{uname}\n"
                    f"▫️ الايدي ؛  {uid}\n\n"
                    f"- الان قم بارسال العدد الذي تريد تحويله الى المستخدم ،\n"
                    f"- عدد النقاط الخاصةه بك ؛ {coin} ",
                    reply_markup=get_back_inline()
                )
                user_field["file"] = "setsendcoin"
                user_field["sendcoinid"] = str(text_message)
                save_user(from_id, juser)
            except Exception:
                await msg.reply_text(
                    "- الايدي الخاص بالمستخدم غير صحيح ، 🔱\n"
                    "- قم بالتاكد من الايدي وارسالة مرة اخرى الى البوت ، 🕊 !",
                    reply_markup=get_back_inline()
                )
        else:
            await msg.reply_text(
                "• ايدي العضو غير صحيح او المستخدم غير مشترك في البوت يرجى التاكد من الايدي او قم بالاشتراك في البوت ، 🔰؛\n"
                "﹎﹎﹎﹎﹎﹎﹎﹎﹎﹎﹎﹎",
                reply_markup=get_back_inline()
            )
        return

    # -------------------- setsendcoin state --------------------
    if current_file == "setsendcoin":
        if text_message != "• العودة ، 🔙 '":
            if text_message.isdigit():
                amount = int(text_message)
                target_id = user_field.get("sendcoinid", "")
                sender_coin = user_field.get("coin", 0)

                if amount > sender_coin:
                    await msg.reply_text(
                        "• نقاطك غير كافية لإتمام التحويل ، ❌",
                        reply_markup=get_back_inline()
                    )
                    return

                # Deduct from sender
                user_field["coin"] = sender_coin - amount
                user_field["file"] = "none"
                save_user(from_id, juser)

                # Add to receiver
                if target_id:
                    t_data = load_user(int(target_id))
                    t_field = t_data["userfild"].setdefault(str(target_id), {
                        "coin": 0, "invite": 0, "channeljoin": [],
                        "listorder": [], "file": "none", "sendcoinid": ""
                    })
                    t_field["coin"] = t_field.get("coin", 0) + amount
                    save_user(int(target_id), t_data)

                    await context.bot.send_message(
                        chat_id=int(target_id),
                        text=f"- تم استلام ؛ {amount} نقطة من مستخدم آخر ، 💚 !",
                        reply_markup=get_back_inline()
                    )

                await msg.reply_text(
                    f"📍 تم تحويل {amount} نقطة بنجاح ✔️",
                    reply_markup=get_back_inline()
                )
            else:
                await msg.reply_text("• يرجى ارسال رقم صحيح ، 🔢")
        else:
            user_field["file"] = "none"
            save_user(from_id, juser)
        return

    # -------------------- Admin: broadcast text --------------------
    if current_file == "sendtoall":
        juser["userfild"][str(from_id)]["file"] = "none"
        save_user(from_id, juser)
        numbers = global_data.get("userlist", [])
        if text_message != "• العودة ، 🔙 '":
            await msg.reply_text(
                f"- تم ارسال الرسالة الى جميع مشتركين البوت بنجاح بواسطة ؛ @{username} ، 📢 !",
                reply_to_message_id=message_id
            )
            for uid in numbers:
                try:
                    await context.bot.send_message(
                        chat_id=uid,
                        text=f"{text_message}\n﹎﹎﹎﹎﹎﹎﹎﹎﹎﹎﹎﹎"
                    )
                except Exception:
                    pass
        return

    # -------------------- Admin: broadcast forward --------------------
    if current_file == "fortoall":
        juser["userfild"][str(from_id)]["file"] = "none"
        save_user(from_id, juser)
        numbers = global_data.get("userlist", [])
        if text_message != "• العودة ، 🔙 '":
            await msg.reply_text(
                f"- تم ارسال التوجيه الى جميع مشتركين البوت بنجاح بواسطة ؛ @{username} ، 📢 !",
                reply_to_message_id=message_id
            )
            for uid in numbers:
                try:
                    await context.bot.forward_message(
                        chat_id=uid,
                        from_chat_id=chat_id,
                        message_id=message_id
                    )
                except Exception:
                    pass
        return

    # -------------------- Admin: remove order/channel --------------------
    if current_file == "remorder":
        if text_message != "• العودة ، 🔙 '":
            await msg.reply_text(
                f"- تم حذف القناة من البوت بنجاح ، ⚠️\n- بواسطة ؛ @{username} ، !",
                reply_to_message_id=message_id
            )
            channels = global_data.get("channellist", [])
            members = global_data.get("setmemberlist", [])
            if text_message in channels:
                idx = channels.index(text_message)
                channels.pop(idx)
                if idx < len(members):
                    members.pop(idx)
            global_data["channellist"] = channels
            global_data["setmemberlist"] = members
            save_global(global_data)
        juser["userfild"][str(from_id)]["file"] = "none"
        save_user(from_id, juser)
        return

    # -------------------- Admin: send coins to user (step 1) --------------------
    if current_file == "adminsendcoin":
        if text_message != "• العودة ، 🔙 '":
            if forward_from:
                fwd_id = forward_from.id
                fwd_username = forward_from.username or ""
                await msg.reply_text(
                    f"حسنا عزيزي المطور\n\nالايدي : {fwd_id}\nالمعرف : @{fwd_username}\n\nدز عدد النقاط الان",
                    reply_to_message_id=message_id,
                    reply_markup=get_back_reply()
                )
                juser["idforsend"] = str(fwd_id)
            else:
                await msg.reply_text(
                    f"ارسل العدد الذي تريد ارسالة الى صاحب الايدي : {text_message}",
                    reply_to_message_id=message_id,
                    reply_markup=get_back_reply()
                )
                juser["idforsend"] = text_message
            juser["userfild"][str(from_id)]["file"] = "sethowsendcoin"
            save_user(from_id, juser)
        return

    # -------------------- Admin: send coins to user (step 2) --------------------
    if current_file == "sethowsendcoin":
        if text_message != "• العودة ، 🔙 '" and text_message.isdigit():
            target_id = juser.get("idforsend", "")
            amount = int(text_message)
            await msg.reply_text(
                f"📍 العدد {amount} تم الارسال الى : {target_id} بنجاح ^_^",
                reply_to_message_id=message_id
            )
            if target_id:
                await context.bot.send_message(
                    chat_id=int(target_id),
                    text=f"- تم ارسال واضافة ؛ {amount} الى نقاطك من قبل مبرمج البوت ، 💚🐬 !",
                    reply_markup=get_back_inline()
                )
                t_data = load_user(int(target_id))
                t_field = t_data["userfild"].setdefault(str(target_id), {"coin": 0})
                t_field["coin"] = t_field.get("coin", 0) + amount
                save_user(int(target_id), t_data)
            juser["userfild"][str(from_id)]["file"] = "none"
            save_user(from_id, juser)
        return

    # -------------------- Admin: coins to all (step 1) --------------------
    if text_message == "📍 نقاط للكل":
        if from_id in DEV:
            await msg.reply_text(
                "ادخل العدد الذي تريده للنقود",
                reply_to_message_id=message_id,
                reply_markup=get_back_reply()
            )
            juser["userfild"][str(from_id)]["file"] = "sendcointoall"
            save_user(from_id, juser)
        return

    # -------------------- Admin: coins to all (step 2) --------------------
    if current_file == "sendcointoall":
        juser["userfild"][str(from_id)]["file"] = "none"
        save_user(from_id, juser)
        if text_message != "• العودة ، 🔙 '" and text_message.isdigit():
            amount = int(text_message)
            numbers = global_data.get("userlist", [])
            await msg.reply_text("تم ارسال النقاط للجميع ✔️", reply_to_message_id=message_id)
            for uid in numbers:
                try:
                    u_data = load_user(uid)
                    u_field = u_data["userfild"].setdefault(str(uid), {"coin": 0})
                    u_field["coin"] = u_field.get("coin", 0) + amount
                    save_user(uid, u_data)
                    await context.bot.send_message(
                        chat_id=uid,
                        text=f"- هدية من قبل الادارة ؛ عدد النقاط التي حصلت عليها {amount} . 🇮🇶 '\n﹎﹎﹎﹎﹎﹎﹎﹎﹎﹎﹎﹎",
                        reply_markup=get_back_inline()
                    )
                except Exception:
                    pass
        return

    # -------------------- Admin: broadcast message menu --------------------
    if text_message == "- ارسال رسالة للكل ، 📢 '":
        if from_id in DEV:
            await msg.reply_text(
                f"- اهلا بك يا ؛ @{username} !\n- الان قم بارسال الرسالة لترسل للكل ، 📢 '",
                reply_to_message_id=message_id,
                reply_markup=get_back_reply()
            )
            juser["userfild"][str(from_id)]["file"] = "sendtoall"
            save_user(from_id, juser)
        return

    # -------------------- Admin: broadcast forward menu --------------------
    if text_message == "- توجيه للكل ، 🧜‍♂ '":
        if from_id in DEV:
            await msg.reply_text(
                f"- اهلا بك يا ؛ @{username} !\n- الان قم بارسال التوجيه ليتم ارسالة للكل ، 🇮🇶 '",
                reply_to_message_id=message_id,
                reply_markup=get_back_reply()
            )
            juser["userfild"][str(from_id)]["file"] = "fortoall"
            save_user(from_id, juser)
        return

    # -------------------- Admin: show channels --------------------
    if text_message == "- عرض القنوات ، 🔱 '":
        if from_id in DEV:
            order = global_data.get("channellist", [])
            result = "\n".join(order)
            await msg.reply_text(
                f"- اهلا بك ؛ @{username} !!\n\n"
                f"◾️ عدد القنوات التي تحت التمويل ؛ {len(order)}\n"
                f"▫️ لستةه معرفات القنوات التي تحت التمويل ؛ 📌\n{result}"
            )
        return

    # -------------------- Admin: delete channel --------------------
    if text_message == "- حذف قناة ، 📛 '":
        if from_id in DEV:
            await msg.reply_text(
                f"- حسنا ياعزيزي ؛ @{username} !\n"
                "- الان قم بارسال معرف القناة التي تود حذفها ، 🔘\n"
                "﹎﹎﹎﹎﹎﹎﹎﹎﹎﹎﹎﹎",
                reply_markup=get_back_reply()
            )
            juser["userfild"][str(from_id)]["file"] = "remorder"
            save_user(from_id, juser)
        return

    # -------------------- Admin: send coins menu --------------------
    if text_message == "- ارسال نقاط ، 🕊 '":
        if from_id in DEV:
            await msg.reply_text(
                "ارسل ايدي العضو الذي تريد الاىسال اليه او ارسل توجيه من العضو",
                reply_markup=get_back_reply()
            )
            juser["userfild"][str(from_id)]["file"] = "adminsendcoin"
            save_user(from_id, juser)
        return

    # -------------------- Fallback --------------------
    await msg.reply_text(
        f"• يرجى استخدام ازرار البوت فقط ارسل /start لرؤيةه الازرار ، للاستفسار او لشراء النقاط عليك مراسلة المبرمج ؛ @{username} ، 💌 !"
    )


# ===================== MAIN =====================

def main():
    app = Application.builder().token(TOKEN).build()

    app.add_handler(CommandHandler("start", message_handler))
    app.add_handler(CallbackQueryHandler(callback_handler))
    app.add_handler(MessageHandler(filters.ALL & ~filters.COMMAND, message_handler))

    print("✅ Bot is running...")
    app.run_polling()


if __name__ == "__main__":
    main()
