const http = require('http');
const mongoose = require('mongoose');
const {
  Client,
  Events,
  GatewayIntentBits,
  EmbedBuilder,
  ActionRowBuilder,
  StringSelectMenuBuilder,
  ButtonBuilder,
  ButtonStyle,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  PermissionsBitField,
  ChannelType,
  MessageFlags
} = require('discord.js');

// --- CONFIGURATION ---
const CONFIG = {
  SERVER_NAME: 'DWEEPCRAFT',
  SERVER_IP: 'play.dweepcraft.com',
  LOG_CHANNEL_ID: '1585348063369761092',
  MC_CONSOLE_CHANNEL_ID: '1585349266677702827', // DiscordSRV console channel ID (optional)
  QR_IMAGE_URL: 'https://i.imgur.com/placeholder.png' // Apna QR code image link yahan daalo
};

// --- MEMBERSHIP PLANS (Baad mein aur plans add karne ke liye bas ek naya block yahan add karo) ---
// Dhyan rahe: plan ke 'id' mein underscore (_) mat rakhna
const PLANS = {
  vip: {
    id: 'vip',
    name: 'VIP Membership',
    price: 50,
    durationDays: 30,
    roleId: '1584479295294939216',
    mcRank: 'vip',
    emoji: '💎',
    description: '₹50 / 30 Days — VIP Role & Whitelist'
  }
};

// --- KEEP-ALIVE SERVER (24/7 UptimeRobot) ---
const PORT = process.env.PORT || 3000;
http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/plain' });
  res.end('DWEEPCRAFT Bot is Online 24/7!');
}).listen(PORT, () => console.log('Keep-alive server running!'));

// --- MONGODB SCHEMA & MODEL ---
const membershipSchema = new mongoose.Schema({
  discordId: { type: String, required: true, unique: true },
  mcName: { type: String, required: true },
  planId: { type: String, default: 'vip' },
  planName: { type: String, default: 'VIP Membership' },
  roleId: { type: String, default: PLANS.vip.roleId },
  mcRank: { type: String, default: 'vip' },
  amount: { type: Number, default: PLANS.vip.price },
  purchasedAt: { type: Date, default: Date.now },
  expiresAt: { type: Date, required: true }
});

const Membership = mongoose.model('Membership', membershipSchema);

// --- DISCORD CLIENT ---
const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.GuildMembers
  ]
});

// --- HELPER: SEND LOG (Embed + Plain Text Fallback + Exact Error Return) ---
async function sendLog(guild, embed, fallbackText) {
  try {
    const logChannel =
      (await guild.channels.fetch(CONFIG.LOG_CHANNEL_ID).catch(() => null)) ||
      (await client.channels.fetch(CONFIG.LOG_CHANNEL_ID).catch(() => null));

    if (!logChannel) {
      const reason = `Channel ID ${CONFIG.LOG_CHANNEL_ID} nahi mila (ya Bot ko View Channel permission nahi hai)`;
      console.error('❌ Log Error:', reason);
      return { ok: false, reason };
    }

    if (!logChannel.isTextBased()) {
      const reason = `Channel #${logChannel.name} text channel nahi hai`;
      console.error('❌ Log Error:', reason);
      return { ok: false, reason };
    }

    try {
      await logChannel.send({ embeds: [embed] });
      console.log(`✅ Log sent to #${logChannel.name}`);
      return { ok: true, channelName: logChannel.name };
    } catch (embedErr) {
      console.warn('⚠️ Embed send fail hua, plain text try kar rahe hain:', embedErr.message);
      await logChannel.send({ content: fallbackText });
      console.log(`✅ Plain text log sent to #${logChannel.name}`);
      return { ok: true, channelName: logChannel.name };
    }
  } catch (err) {
    console.error('❌ Log send failed:', err.message);
    return {
      ok: false,
      reason: `${err.message} (Payment logs channel mein Bot ko View Channel, Send Messages aur Embed Links allow karo)`
    };
  }
}

// --- HELPER: SEND MINECRAFT CONSOLE COMMANDS ---
async function sendMcCommands(guild, commands) {
  if (!/^\d{17,20}$/.test(CONFIG.MC_CONSOLE_CHANNEL_ID)) return;
  try {
    const mcChannel = await guild.channels.fetch(CONFIG.MC_CONSOLE_CHANNEL_ID).catch(() => null);
    if (!mcChannel || !mcChannel.isTextBased()) return;
    for (const cmd of commands) {
      await mcChannel.send(cmd);
    }
  } catch (err) {
    console.error('❌ MC Console command error:', err.message);
  }
}

// --- BOT READY EVENT ---
client.once(Events.ClientReady, async (readyClient) => {
  console.log(`✅ Bot Online hai: ${readyClient.user.tag}`);

  try {
    await mongoose.connect(process.env.MONGO_URI);
    console.log('✅ MongoDB Atlas connected successfully!');
  } catch (err) {
    console.error('❌ MongoDB connection error:', err);
  }

  // Har 10 minute mein expired memberships check karega
  setInterval(checkExpiredMemberships, 10 * 60 * 1000);
});

// --- AUTO EXPIRE FUNCTION ---
async function checkExpiredMemberships() {
  if (mongoose.connection.readyState !== 1) return;

  try {
    const now = new Date();
    const expiredList = await Membership.find({ expiresAt: { $lte: now } });

    for (const record of expiredList) {
      const roleId = record.roleId || PLANS.vip.roleId;
      const mcRank = record.mcRank || 'vip';

      for (const guild of client.guilds.cache.values()) {
        const member = await guild.members.fetch(record.discordId).catch(() => null);
        if (member && member.roles.cache.has(roleId)) {
          await member.roles.remove(roleId).catch(() => null);
        }

        await sendMcCommands(guild, [
          `lp user ${record.mcName} parent remove ${mcRank}`,
          `whitelist remove ${record.mcName}`
        ]);

        const expireEmbed = new EmbedBuilder()
          .setColor('#FF4444')
          .setTitle('⏰ Membership Expired')
          .addFields(
            { name: 'User', value: `<@${record.discordId}> (\`${record.discordId}\`)`, inline: true },
            { name: 'Plan', value: record.planName || 'VIP Membership', inline: true },
            { name: 'MC IGN', value: `\`${record.mcName}\``, inline: true }
          )
          .setTimestamp();

        const fallback = `⏰ **Membership Expired:** <@${record.discordId}> | Plan: ${record.planName || 'VIP Membership'} | MC: \`${record.mcName}\``;
        await sendLog(guild, expireEmbed, fallback);
      }

      await Membership.deleteOne({ _id: record._id });
    }
  } catch (err) {
    console.error('❌ Expiry check error:', err);
  }
}

// --- APPROVE HELPER FUNCTION ---
async function approveMember(guild, targetMember, mcName, approvedBy, plan = PLANS.vip) {
  const now = new Date();
  const expiresAt = new Date(now.getTime() + plan.durationDays * 24 * 60 * 60 * 1000);
  const expiryUnix = Math.floor(expiresAt.getTime() / 1000);

  // 1. MongoDB mein save ya update karo
  await Membership.findOneAndUpdate(
    { discordId: targetMember.id },
    {
      discordId: targetMember.id,
      mcName,
      planId: plan.id,
      planName: plan.name,
      roleId: plan.roleId,
      mcRank: plan.mcRank,
      amount: plan.price,
      purchasedAt: now,
      expiresAt
    },
    { upsert: true, new: true }
  );

  // 2. Discord Role do (Agar role error aaye toh bhi log nahi rukega)
  let roleError = null;
  try {
    if (!targetMember.roles.cache.has(plan.roleId)) {
      await targetMember.roles.add(plan.roleId);
    }
  } catch (err) {
    console.error('❌ Role add error:', err.message);
    roleError = err.message;
  }

  // 3. Minecraft VIP & Whitelist (DiscordSRV)
  await sendMcCommands(guild, [
    `whitelist add ${mcName}`,
    `lp user ${mcName} parent add ${plan.mcRank}`
  ]);

  // 4. Payment / Transaction Log Channel mein message bhejo
  const txEmbed = new EmbedBuilder()
    .setColor('#00FF88')
    .setTitle('💰 New Membership Transaction')
    .addFields(
      { name: '👤 User', value: `${targetMember} (\`${targetMember.id}\`)`, inline: true },
      { name: '💎 Plan', value: plan.name, inline: true },
      { name: '🎮 MC IGN', value: `\`${mcName}\``, inline: true },
      { name: '💵 Amount', value: `₹${plan.price} (${plan.durationDays} Days)`, inline: true },
      { name: '⏳ Expires On', value: `<t:${expiryUnix}:D> (<t:${expiryUnix}:R>)`, inline: true },
      { name: '✅ Approved By', value: `${approvedBy}`, inline: true }
    )
    .setFooter({ text: CONFIG.SERVER_NAME })
    .setTimestamp();

  const fallbackText =
    `💰 **New Membership Transaction**\n` +
    `👤 User: ${targetMember} (\`${targetMember.id}\`)\n` +
    `💎 Plan: ${plan.name}\n` +
    `🎮 MC IGN: \`${mcName}\`\n` +
    `💵 Amount: ₹${plan.price} (${plan.durationDays} Days)\n` +
    `⏳ Expires: <t:${expiryUnix}:D>\n` +
    `✅ Approved By: ${approvedBy}`;

  const logResult = await sendLog(guild, txEmbed, fallbackText);

  return { expiresAt, roleError, logResult };
}

// --- PREFIX COMMANDS (!) ---
client.on(Events.MessageCreate, async (message) => {
  if (message.author.bot || !message.guild || !message.content.startsWith('!')) return;

  const args = message.content.slice(1).trim().split(/ +/);
  const command = args.shift().toLowerCase();

  try {
    // 1. HELP
    if (command === 'help') {
      const embed = new EmbedBuilder()
        .setColor('#00AAFF')
        .setTitle(`📌 ${CONFIG.SERVER_NAME} Bot Commands`)
        .setDescription(
          '`!ip` - Server IP dekho\n' +
          '`!check [@user]` - Membership validity check karo\n\n' +
          '**Admin Commands:**\n' +
          '`!setup` - Open Ticket panel lagao\n' +
          '`!approve @user <MC_IGN>` - Manually membership approve karo\n' +
          '`!members` ya `!list` - Active members list dekho\n' +
          '`!remove @user` - Kisi member ko manually remove karo\n' +
          '`!testlog` - Payment log channel test karo\n' +
          '`!nuke` - Channel clear karo'
        );
      return message.reply({ embeds: [embed] });
    }

    // 2. IP
    if (command === 'ip') {
      return message.reply(`🎮 **${CONFIG.SERVER_NAME} Server IP:** \`${CONFIG.SERVER_IP}\``);
    }

    // 3. CHECK
    if (command === 'check') {
      const target = message.mentions.members.first() || message.member;
      const data = await Membership.findOne({ discordId: target.id });
      if (!data) {
        return message.reply(`ℹ️ ${target.user.username} ke paas koi active membership nahi hai.`);
      }
      const expiryUnix = Math.floor(new Date(data.expiresAt).getTime() / 1000);
      return message.reply(
        `✅ **Active Membership**\n` +
        `👤 User: ${target}\n` +
        `💎 Plan: ${data.planName || 'VIP Membership'}\n` +
        `🎮 MC IGN: \`${data.mcName}\`\n` +
        `⏳ Expires: <t:${expiryUnix}:R> (<t:${expiryUnix}:D>)`
      );
    }

    // --- ADMIN ONLY CHECK ---
    if (!message.member.permissions.has(PermissionsBitField.Flags.Administrator)) {
      return;
    }

    // 4. TEST LOG CHANNEL (!testlog)
    if (command === 'testlog') {
      const testEmbed = new EmbedBuilder()
        .setColor('#00AAFF')
        .setTitle('✅ Payment Log Channel Working!')
        .setDescription(`Tested by ${message.author}`)
        .setTimestamp();

      const res = await sendLog(message.guild, testEmbed, `✅ Payment Log Channel Working! Tested by ${message.author}`);
      if (res.ok) {
        return message.reply(`✅ Test log successfully **#${res.channelName}** mein bhej diya gaya hai!`);
      }
      return message.reply(`❌ **Log channel mein message nahi gaya!**\nWajah: \`${res.reason}\``);
    }

    // 5. SETUP TICKET PANEL (SIRF OPEN TICKET BUTTON)
    if (command === 'setup') {
      const embed = new EmbedBuilder()
        .setColor('#00FF88')
        .setTitle(`🎫 ${CONFIG.SERVER_NAME} Membership Tickets`)
        .setDescription(
          `Membership buy karne ke liye neeche **Open Ticket** button par click karein.\n\n` +
          `1️⃣ Membership select karein\n` +
          `2️⃣ Apna Minecraft IGN daalein\n` +
          `3️⃣ Ticket mein QR par payment karke screenshot bhejein`
        )
        .setFooter({ text: `${CONFIG.SERVER_NAME} • Automated Ticket System` });

      const openBtn = new ButtonBuilder()
        .setCustomId('open_ticket_btn')
        .setLabel('Open Ticket')
        .setStyle(ButtonStyle.Success)
        .setEmoji('🎫');

      const row = new ActionRowBuilder().addComponents(openBtn);
      await message.channel.send({ embeds: [embed], components: [row] });
      return message.delete().catch(() => null);
    }

    // 6. NUKE
    if (command === 'nuke') {
      const pos = message.channel.position;
      const newChannel = await message.channel.clone();
      await message.channel.delete();
      await newChannel.setPosition(pos);
      return newChannel.send('💣 Channel nuked & cleaned!');
    }

    // 7. MANUAL APPROVE
    if (command === 'approve') {
      const target = message.mentions.members.first();
      const mcName = args[1];
      if (!target || !mcName) {
        return message.reply('⚠️ Sahi format: `!approve @user <MC_IGN>`');
      }

      const { expiresAt, roleError, logResult } = await approveMember(
        message.guild,
        target,
        mcName,
        message.author,
        PLANS.vip
      );
      const expiryUnix = Math.floor(expiresAt.getTime() / 1000);

      let replyMsg = `✅ **Approved!** ${target} (MC: \`${mcName}\`) ko **${PLANS.vip.name}** mil gaya hai.\n⏳ Expires: <t:${expiryUnix}:D>`;
      if (roleError) replyMsg += `\n⚠️ **Role Error:** \`${roleError}\` (Bot ka role upar rakho)`;
      if (!logResult.ok) replyMsg += `\n⚠️ **Payment Log Error:** \`${logResult.reason}\``;

      return message.reply(replyMsg);
    }

    // 8. ALL ACTIVE MEMBERS LIST
    if (command === 'members' || command === 'list') {
      const allMembers = await Membership.find({}).sort({ expiresAt: 1 });
      if (allMembers.length === 0) {
        return message.reply('ℹ️ Abhi koi active membership nahi hai.');
      }

      const lines = allMembers.map((m, i) => {
        const exp = Math.floor(new Date(m.expiresAt).getTime() / 1000);
        return `**${i + 1}.** <@${m.discordId}> | ${m.planName || 'VIP'} | MC: \`${m.mcName}\` | Exp: <t:${exp}:R>`;
      });

      const embed = new EmbedBuilder()
        .setColor('#00AAFF')
        .setTitle(`📋 Active Memberships (${allMembers.length})`)
        .setDescription(lines.join('\n').slice(0, 4000));

      return message.reply({ embeds: [embed] });
    }

    // 9. MANUAL REMOVE MEMBERSHIP
    if (command === 'remove') {
      const target = message.mentions.members.first();
      if (!target) {
        return message.reply('⚠️ Sahi format: `!remove @user`');
      }

      const data = await Membership.findOne({ discordId: target.id });
      if (!data) {
        return message.reply(`ℹ️ ${target.user.username} ke paas koi active membership nahi hai.`);
      }

      const roleId = data.roleId || PLANS.vip.roleId;
      const mcRank = data.mcRank || 'vip';

      if (target.roles.cache.has(roleId)) {
        await target.roles.remove(roleId).catch(() => null);
      }

      await sendMcCommands(message.guild, [
        `lp user ${data.mcName} parent remove ${mcRank}`,
        `whitelist remove ${data.mcName}`
      ]);

      const removeEmbed = new EmbedBuilder()
        .setColor('#FF4444')
        .setTitle('🗑️ Membership Removed')
        .addFields(
          { name: 'User', value: `${target} (\`${target.id}\`)`, inline: true },
          { name: 'Plan', value: data.planName || 'VIP Membership', inline: true },
          { name: 'MC IGN', value: `\`${data.mcName}\``, inline: true },
          { name: 'Removed By', value: `${message.author}`, inline: true }
        )
        .setTimestamp();

      const fallback = `🗑️ **Membership Removed:** ${target} | MC: \`${data.mcName}\` | By: ${message.author}`;
      await sendLog(message.guild, removeEmbed, fallback);
      await Membership.deleteOne({ discordId: target.id });

      return message.reply(
        `✅ **Done!** ${target} (MC: \`${data.mcName}\`) ki membership, role aur whitelist hata diya gaya hai.`
      );
    }
  } catch (err) {
    console.error('❌ Command error:', err);
    return message.reply(`❌ Command error: \`${err.message}\``);
  }
});

// --- INTERACTIONS (1st: Membership Selection -> 2nd: IGN Modal -> 3rd: Open Ticket) ---
client.on(Events.InteractionCreate, async (interaction) => {
  try {
    // STEP 1: Open Ticket Button -> 1st Popup (Membership Selection Menu)
    if (interaction.isButton() && interaction.customId === 'open_ticket_btn') {
      const options = Object.values(PLANS).map((plan) => ({
        label: `${plan.name} (₹${plan.price} / ${plan.durationDays} Days)`,
        description: plan.description,
        value: plan.id,
        emoji: plan.emoji
      }));

      const menu = new StringSelectMenuBuilder()
        .setCustomId('select_membership_menu')
        .setPlaceholder('Apni membership select karein...')
        .addOptions(options);

      const row = new ActionRowBuilder().addComponents(menu);

      return await interaction.reply({
        content: '👇 **Step 1:** Neeche se apni membership select karein:',
        components: [row],
        flags: MessageFlags.Ephemeral
      });
    }

    // STEP 2: Membership Select -> 2nd Popup (Minecraft IGN Modal)
    if (interaction.isStringSelectMenu() && interaction.customId === 'select_membership_menu') {
      const planId = interaction.values[0];
      const plan = PLANS[planId] || PLANS.vip;

      const modal = new ModalBuilder()
        .setCustomId(`ign_modal_${plan.id}`)
        .setTitle(`${plan.name} - IGN Daalein`);

      const ignInput = new TextInputBuilder()
        .setCustomId('mc_ign')
        .setLabel('Apna exact Minecraft IGN likho')
        .setStyle(TextInputStyle.Short)
        .setMaxLength(25)
        .setRequired(true);

      modal.addComponents(new ActionRowBuilder().addComponents(ignInput));
      return await interaction.showModal(modal);
    }

    // STEP 3: IGN Submit -> Private Ticket Channel banao + Payment QR + Approve/Close Buttons
    if (interaction.isModalSubmit() && interaction.customId.startsWith('ign_modal_')) {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });

      const planId = interaction.customId.replace('ign_modal_', '');
      const plan = PLANS[planId] || PLANS.vip;
      const mcIgn = interaction.fields.getTextInputValue('mc_ign').trim();
      const guild = interaction.guild;

      const safeName = interaction.user.username.toLowerCase().replace(/[^a-z0-9-]/g, '') || 'user';
      const channel = await guild.channels.create({
        name: `ticket-${safeName}`,
        type: ChannelType.GuildText,
        permissionOverwrites: [
          {
            id: guild.id,
            deny: [PermissionsBitField.Flags.ViewChannel]
          },
          {
            id: interaction.user.id,
            allow: [
              PermissionsBitField.Flags.ViewChannel,
              PermissionsBitField.Flags.SendMessages,
              PermissionsBitField.Flags.AttachFiles
            ]
          },
          {
            id: client.user.id,
            allow: [
              PermissionsBitField.Flags.ViewChannel,
              PermissionsBitField.Flags.SendMessages,
              PermissionsBitField.Flags.EmbedLinks,
              PermissionsBitField.Flags.ManageChannels
            ]
          }
        ]
      });

      const payEmbed = new EmbedBuilder()
        .setColor('#FFAA00')
        .setTitle(`🎫 ${plan.name} Ticket`)
        .setDescription(
          `👤 **User:** ${interaction.user}\n` +
          `💎 **Plan:** ${plan.name}\n` +
          `🎮 **MC IGN:** \`${mcIgn}\`\n` +
          `💰 **Amount:** ₹${plan.price} / ${plan.durationDays} Days\n\n` +
          `Neeche diye gaye QR code par payment karke **screenshot** yahan bhej do. Staff verify karke approve kar dega.`
        )
        .setImage(CONFIG.QR_IMAGE_URL);

      const approveBtn = new ButtonBuilder()
        .setCustomId(`approve_${plan.id}_${interaction.user.id}_${mcIgn}`)
        .setLabel('Approve (Admin Only)')
        .setStyle(ButtonStyle.Success)
        .setEmoji('✅');

      const closeBtn = new ButtonBuilder()
        .setCustomId('close_ticket')
        .setLabel('Close Ticket')
        .setStyle(ButtonStyle.Danger)
        .setEmoji('🔒');

      const row = new ActionRowBuilder().addComponents(approveBtn, closeBtn);
      await channel.send({ content: `${interaction.user}`, embeds: [payEmbed], components: [row] });

      return await interaction.editReply({ content: `✅ Tumhara ticket ban gaya hai: ${channel}` });
    }

    // STEP 4: Approve Button -> MongoDB + Role + Payment Log
    if (interaction.isButton() && interaction.customId.startsWith('approve_')) {
      if (!interaction.member.permissions.has(PermissionsBitField.Flags.Administrator)) {
        return await interaction.reply({
          content: '❌ Sirf Admins yeh button daba sakte hain!',
          flags: MessageFlags.Ephemeral
        });
      }

      await interaction.deferUpdate();

      const [, planId, userId, ...mcParts] = interaction.customId.split('_');
      const mcName = mcParts.join('_');
      const plan = PLANS[planId] || PLANS.vip;

      const targetMember = await interaction.guild.members.fetch(userId).catch(() => null);
      if (!targetMember) {
        return await interaction.followUp({
          content: '❌ User server mein nahi mila.',
          flags: MessageFlags.Ephemeral
        });
      }

      const { expiresAt, roleError, logResult } = await approveMember(
        interaction.guild,
        targetMember,
        mcName,
        interaction.user,
        plan
      );
      const expiryUnix = Math.floor(expiresAt.getTime() / 1000);

      const closeBtn = new ButtonBuilder()
        .setCustomId('close_ticket')
        .setLabel('Close Ticket')
        .setStyle(ButtonStyle.Danger)
        .setEmoji('🔒');

      await interaction.editReply({ components: [new ActionRowBuilder().addComponents(closeBtn)] });

      let msg = `✅ **Payment Approved!** ${targetMember} (MC: \`${mcName}\`) ko **${plan.name}** de diya gaya hai.\n⏳ Expires: <t:${expiryUnix}:D>`;
      if (roleError) msg += `\n⚠️ **Role Error:** \`${roleError}\` (Bot ka role upar rakho)`;
      if (!logResult.ok) msg += `\n⚠️ **Payment Log Error:** \`${logResult.reason}\``;

      return await interaction.followUp(msg);
    }

    // STEP 5: Close Ticket Button
    if (interaction.isButton() && interaction.customId === 'close_ticket') {
      if (!interaction.member.permissions.has(PermissionsBitField.Flags.Administrator)) {
        return await interaction.reply({
          content: '❌ Sirf Admins ticket close kar sakte hain!',
          flags: MessageFlags.Ephemeral
        });
      }

      await interaction.reply('🔒 Yeh ticket **5 seconds** mein delete ho jayega...');
      setTimeout(() => {
        interaction.channel.delete().catch(() => null);
      }, 5000);
    }
  } catch (err) {
    console.error('❌ Interaction error:', err);
    if (interaction.isRepliable()) {
      const msg = { content: `❌ Error: \`${err.message}\``, flags: MessageFlags.Ephemeral };
      if (interaction.replied || interaction.deferred) {
        await interaction.followUp(msg).catch(() => null);
      } else {
        await interaction.reply(msg).catch(() => null);
      }
    }
  }
});

client.login(process.env.TOKEN);
