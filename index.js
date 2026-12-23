const http = require('http');
const fs = require('fs');
const {
  Client,
  GatewayIntentBits,
  PermissionsBitField,
  EmbedBuilder,
  ChannelType,
  ButtonBuilder,
  ActionRowBuilder,
  ButtonStyle,
  StringSelectMenuBuilder,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle
} = require('discord.js');

// ==========================================
// ⚙️ APNI SETTINGS YAHAN DAALO (IDs)
// ==========================================
const CONFIG = {
  PREFIX: '!',
  MEMBER_ROLE_ID: '1584479295294939216',        // Jo role 30 din ke liye dena hai
  LOG_CHANNEL_ID: '1585289744487551107',        // Jahan payment logs save honge
  MC_CONSOLE_CHANNEL_ID: 'YAHAN_DISCORDSRV_CONSOLE_ID', // DiscordSRV console channel ID (Whitelist + In-game role ke liye zaroori)
  QR_IMAGE_URL: 'https://i.imgur.com/example.png',     // Apne UPI QR code ki image link
  SERVER_IP: 'play.dweepcraft.com',                    // Apne Minecraft server ka IP
  MEMBERSHIP_PRICE: '₹50 / 30 Days'
};

// ==========================================
// 🌐 RENDER 24/7 KEEP-ALIVE SERVER
// ==========================================
http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/plain' });
  res.end('DWEEPCRAFT Bot is Online 24/7!');
}).listen(process.env.PORT || 3000, () => {
  console.log('Keep-alive server running!');
});

// ==========================================
// 🤖 DISCORD CLIENT SETUP
// ==========================================
const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.GuildMembers
  ]
});

const DATA_FILE = './memberships.json';
let memberships = {};

if (fs.existsSync(DATA_FILE)) {
  try {
    memberships = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
  } catch (e) {
    memberships = {};
  }
}

function saveData() {
  fs.writeFileSync(DATA_FILE, JSON.stringify(memberships, null, 2));
}

client.once('ready', () => {
  console.log(`✅ Bot Online hai: ${client.user.tag}`);

  // Har 1 ghante mein check karega ki kisi ki 30-day membership khatam toh nahi hui
  setInterval(async () => {
    const now = Date.now();
    for (const userId in memberships) {
      const data = memberships[userId];
      if (now >= data.expiresAt) {
        try {
          const guild = client.guilds.cache.get(data.guildId);
          if (!guild) continue;

          // Discord Role remove karo
          const member = await guild.members.fetch(userId).catch(() => null);
          if (member && member.roles.cache.has(CONFIG.MEMBER_ROLE_ID)) {
            await member.roles.remove(CONFIG.MEMBER_ROLE_ID);
          }

          // Minecraft se rank aur whitelist hatane ka command
          const mcChannel = guild.channels.cache.get(CONFIG.MC_CONSOLE_CHANNEL_ID);
          if (mcChannel) {
            mcChannel.send(`lp user ${data.mcName} parent remove vip`);
            mcChannel.send(`whitelist remove ${data.mcName}`);
          }

          // Log channel mein update bhejo
          const logChannel = guild.channels.cache.get(CONFIG.LOG_CHANNEL_ID);
          if (logChannel) {
            logChannel.send(`⏳ **Membership Expired:** <@${userId}> (MC: \`${data.mcName}\`) ka 30-day plan khatam ho gaya aur role + whitelist hata diya gaya.`);
          }

          delete memberships[userId];
          saveData();
        } catch (err) {
          console.error('Expiry check error:', err);
        }
      }
    }
  }, 60 * 60 * 1000); // 1 Hour
});

// ==========================================
// 💬 COMMAND HANDLER (ADMIN ONLY)
// ==========================================
client.on('messageCreate', async (message) => {
  if (message.author.bot || !message.guild) return;
  if (!message.content.startsWith(CONFIG.PREFIX)) return;
  if (!message.member.permissions.has(PermissionsBitField.Flags.Administrator)) return;

  const args = message.content.slice(CONFIG.PREFIX.length).trim().split(/ +/);
  const command = args.shift().toLowerCase();

  // 1. HELP COMMAND
  if (command === 'help') {
    const helpEmbed = new EmbedBuilder()
      .setColor('#00FF88')
      .setTitle('🛡️ DWEEPCRAFT Bot Commands')
      .addFields(
        { name: '🎟️ Ticket & Channel', value: '`!setup` - Ticket Button panel bhejo\n`!nuke` - Channel ke saare messages delete karo\n`!close` - Ticket channel delete karo' },
        { name: '👑 Membership', value: '`!approve @user <MC_Name> <Amount>` - Manual approve\n`!check @user` - Membership ke bache hue din dekho\n`!ip` - Minecraft server IP dekho' }
      )
      .setFooter({ text: 'DWEEPCRAFT Automated System' });

    return message.reply({ embeds: [helpEmbed] });
  }

  // 2. NUKE COMMAND (!nuke)
  if (command === 'nuke') {
    try {
      const position = message.channel.position;
      const newChannel = await message.channel.clone();
      await message.channel.delete();
      await newChannel.setPosition(position);
      return newChannel.send('💥 **Channel Nuke ho gaya!** Saare purane messages delete kar diye gaye hain.');
    } catch (err) {
      console.error(err);
      return message.reply('❌ Channel nuke karne mein error aaya. Bot ko **Manage Channels** permission do.');
    }
  }

  // 3. TICKET PANEL SETUP (!setup)
  if (command === 'setup') {
    const setupEmbed = new EmbedBuilder()
      .setColor('#5865F2')
      .setTitle('🎟️ DWEEPCRAFT Membership Ticket')
      .setDescription(`Membership kharidne ke liye neeche diye gaye button par click karein.\n\n**Plan:** ${CONFIG.MEMBERSHIP_PRICE}`)
      .setFooter({ text: 'Button dabane par plan select karne ka option aayega' });

    const ticketButton = new ButtonBuilder()
      .setCustomId('open_ticket')
      .setLabel('Open Ticket')
      .setEmoji('🎟️')
      .setStyle(ButtonStyle.Success);

    const row = new ActionRowBuilder().addComponents(ticketButton);

    await message.channel.send({ embeds: [setupEmbed], components: [row] });
    return message.delete().catch(() => {});
  }

  // 4. SERVER IP COMMAND
  if (command === 'ip' || command === 'server') {
    return message.reply(`🎮 **DWEEPCRAFT Server IP:** \`${CONFIG.SERVER_IP}\``);
  }

  // 5. MANUAL PAYMENT APPROVE (!approve @user MCName Amount)
  if (command === 'approve') {
    const target = message.mentions.members.first();
    const mcName = args[1];
    const amount = args[2] || '50';

    if (!target || !mcName) {
      return message.reply('⚠️ Sahi format: `!approve @user MinecraftName Amount`\nExample: `!approve @Keshav Keshav_MC 50`');
    }

    try {
      await target.roles.add(CONFIG.MEMBER_ROLE_ID);

      const expiresAt = Date.now() + (30 * 24 * 60 * 60 * 1000);
      memberships[target.id] = {
        guildId: message.guild.id,
        mcName: mcName,
        amount: amount,
        approvedBy: message.author.tag,
        expiresAt: expiresAt
      };
      saveData();

      const mcChannel = message.guild.channels.cache.get(CONFIG.MC_CONSOLE_CHANNEL_ID);
      if (mcChannel) {
        mcChannel.send(`whitelist add ${mcName}`);
        mcChannel.send(`lp user ${mcName} parent addtemp vip 30d`);
      }

      const logChannel = message.guild.channels.cache.get(CONFIG.LOG_CHANNEL_ID);
      if (logChannel) {
        const logEmbed = new EmbedBuilder()
          .setColor('#00FF00')
          .setTitle('🧾 New Membership Approved')
          .addFields(
            { name: 'Discord User', value: `${target} (${target.id})`, inline: true },
            { name: 'Minecraft IGN', value: `\`${mcName}\``, inline: true },
            { name: 'Amount', value: `₹${amount}`, inline: true },
            { name: 'Approved By', value: `${message.author}`, inline: true },
            { name: 'Expires On', value: `<t:${Math.floor(expiresAt / 1000)}:D>`, inline: true }
          )
          .setTimestamp();

        logChannel.send({ embeds: [logEmbed] });
      }

      return message.reply(`✅ **Payment Verified!** ${target} (MC: \`${mcName}\`) ko Discord role, Whitelist aur 30 din ka In-Game VIP role mil gaya hai.`);
    } catch (err) {
      console.error(err);
      return message.reply('❌ Role dene mein error aaya. Check karo ki Bot ka role, Member role se **upar** ho.');
    }
  }

  // 6. CHECK MEMBERSHIP STATUS (!check)
  if (command === 'check') {
    const target = message.mentions.members.first() || message.member;
    const data = memberships[target.id];

    if (!data) {
      return message.reply(`ℹ️ ${target.user.username} ke paas abhi koi active membership nahi hai.`);
    }

    const daysLeft = Math.ceil((data.expiresAt - Date.now()) / (1000 * 60 * 60 * 24));
    return message.reply(`📅 **Membership Active:**\n**Minecraft IGN:** \`${data.mcName}\`\n**Bache hue din:** ${daysLeft} din (<t:${Math.floor(data.expiresAt / 1000)}:R> expire hoga)`);
  }

  // 7. CLOSE TICKET (!close)
  if (command === 'close') {
    if (!message.channel.name.startsWith('ticket-')) {
      return message.reply('❌ Ye command sirf ticket channel ke andar kaam karti hai.');
    }

    await message.reply('🔒 Ticket 3 seconds mein delete ho raha hai...');
    setTimeout(() => {
      message.channel.delete().catch(() => {});
    }, 3000);
  }
});

// ==========================================
// 🖱️ INTERACTION HANDLER (BUTTONS, MENU, MODAL)
// ==========================================
client.on('interactionCreate', async (interaction) => {

  // STEP 1: OPEN TICKET BUTTON -> MEMBERSHIP SELECT MENU
  if (interaction.isButton() && interaction.customId === 'open_ticket') {
    const channelName = `ticket-${interaction.user.username.toLowerCase().replace(/[^a-z0-9]/g, '')}`;
    const existing = interaction.guild.channels.cache.find(c => c.name === channelName);

    if (existing) {
      return interaction.reply({ content: `❌ Tumhara ticket pehle se khula hai: ${existing}`, ephemeral: true });
    }

    const planMenu = new StringSelectMenuBuilder()
      .setCustomId('select_membership')
      .setPlaceholder('Apna Membership Plan select karo...')
      .addOptions([
        {
          label: 'VIP Membership - ₹50',
          description: '30 Days Whitelist + In-Game VIP Role + Discord Role',
          value: '50',
          emoji: '👑'
        }
      ]);

    const row = new ActionRowBuilder().addComponents(planMenu);

    return interaction.reply({
      content: '👇 Neeche se apna Membership Plan select karo:',
      components: [row],
      ephemeral: true
    });
  }

  // STEP 2: PLAN SELECT -> IGN POPUP BOX (MODAL)
  if (interaction.isStringSelectMenu() && interaction.customId === 'select_membership') {
    const selectedPrice = interaction.values[0];

    const modal = new ModalBuilder()
      .setCustomId(`ticket_modal|${selectedPrice}`)
      .setTitle('Minecraft Details');

    const ignInput = new TextInputBuilder()
      .setCustomId('mc_ign')
      .setLabel('Apna Minecraft Username (IGN) likho')
      .setPlaceholder('Example: Keshav_MC')
      .setStyle(TextInputStyle.Short)
      .setRequired(true);

    const row = new ActionRowBuilder().addComponents(ignInput);
    modal.addComponents(row);

    return interaction.showModal(modal);
  }

  // STEP 3: MODAL SUBMIT -> TICKET CHANNEL + QR + ADMIN APPROVE BUTTON
  if (interaction.isModalSubmit() && interaction.customId.startsWith('ticket_modal|')) {
    const selectedPrice = interaction.customId.split('|')[1];
    const mcName = interaction.fields.getTextInputValue('mc_ign').trim();
    const channelName = `ticket-${interaction.user.username.toLowerCase().replace(/[^a-z0-9]/g, '')}`;

    try {
      const ticketChannel = await interaction.guild.channels.create({
        name: channelName,
        type: ChannelType.GuildText,
        permissionOverwrites: [
          {
            id: interaction.guild.id,
            deny: [PermissionsBitField.Flags.ViewChannel]
          },
          {
            id: interaction.user.id,
            allow: [PermissionsBitField.Flags.ViewChannel, PermissionsBitField.Flags.SendMessages, PermissionsBitField.Flags.AttachFiles]
          }
        ]
      });

      const qrEmbed = new EmbedBuilder()
        .setColor('#FFD700')
        .setTitle('💳 DWEEPCRAFT Membership Payment')
        .setDescription(`Hello ${interaction.user}!\n\n**Selected Plan:** ₹${selectedPrice} (30 Days)\n**Minecraft IGN:** \`${mcName}\`\n\n1. Neeche diye gaye QR Code par **₹${selectedPrice}** UPI payment karo.\n2. Payment ka **Screenshot** yahan bhejo.\n3. Admin neeche wale button se approve karte hi tumhe Whitelist + Roles mil jayenge.`)
        .setImage(CONFIG.QR_IMAGE_URL)
        .setFooter({ text: 'Ticket band karne ke liye Admin !close likhega' });

      const approveBtn = new ButtonBuilder()
        .setCustomId(`approve_btn|${interaction.user.id}|${mcName}|${selectedPrice}`)
        .setLabel('Approve Payment (Admin)')
        .setEmoji('✅')
        .setStyle(ButtonStyle.Success);

      const row = new ActionRowBuilder().addComponents(approveBtn);

      await ticketChannel.send({ content: `${interaction.user}`, embeds: [qrEmbed], components: [row] });
      return interaction.reply({ content: `✅ Tumhara ticket ban gaya hai: ${ticketChannel}`, ephemeral: true });
    } catch (err) {
      console.error(err);
      return interaction.reply({ content: '❌ Ticket banane mein dikkat aayi. Bot ko **Manage Channels** permission do.', ephemeral: true });
    }
  }

  // STEP 4: ADMIN APPROVE BUTTON CLICK -> WHITELIST + IN-GAME ROLE + DISCORD ROLE
  if (interaction.isButton() && interaction.customId.startsWith('approve_btn|')) {
    if (!interaction.member.permissions.has(PermissionsBitField.Flags.Administrator)) {
      return interaction.reply({ content: '❌ Ye button sirf Admins click kar sakte hain.', ephemeral: true });
    }

    const [, userId, mcName, amount] = interaction.customId.split('|');

    try {
      const target = await interaction.guild.members.fetch(userId);

      // 1. Discord Role do
      await target.roles.add(CONFIG.MEMBER_ROLE_ID);

      // 2. 30 din ka timer save karo
      const expiresAt = Date.now() + (30 * 24 * 60 * 60 * 1000);
      memberships[userId] = {
        guildId: interaction.guild.id,
        mcName: mcName,
        amount: amount,
        approvedBy: interaction.user.tag,
        expiresAt: expiresAt
      };
      saveData();

      // 3. Minecraft Server par Whitelist + VIP Role (DiscordSRV console channel)
      const mcChannel = interaction.guild.channels.cache.get(CONFIG.MC_CONSOLE_CHANNEL_ID);
      if (mcChannel) {
        mcChannel.send(`whitelist add ${mcName}`);
        mcChannel.send(`lp user ${mcName} parent addtemp vip 30d`);
      }

      // 4. Payment Log bhejo
      const logChannel = interaction.guild.channels.cache.get(CONFIG.LOG_CHANNEL_ID);
      if (logChannel) {
        const logEmbed = new EmbedBuilder()
          .setColor('#00FF00')
          .setTitle('🧾 New Membership Approved')
          .addFields(
            { name: 'Discord User', value: `${target} (${target.id})`, inline: true },
            { name: 'Minecraft IGN', value: `\`${mcName}\``, inline: true },
            { name: 'Amount', value: `₹${amount}`, inline: true },
            { name: 'Approved By', value: `${interaction.user}`, inline: true },
            { name: 'Expires On', value: `<t:${Math.floor(expiresAt / 1000)}:D>`, inline: true }
          )
          .setTimestamp();

        logChannel.send({ embeds: [logEmbed] });
      }

      // Button ko disable kar do taaki dobara click na ho
      const disabledBtn = new ButtonBuilder()
        .setCustomId('approved_done')
        .setLabel('Approved')
        .setEmoji('✅')
        .setStyle(ButtonStyle.Secondary)
        .setDisabled(true);

      await interaction.update({ components: [new ActionRowBuilder().addComponents(disabledBtn)] });
      return interaction.followUp(`✅ **Approved!** ${target} (MC: \`${mcName}\`) ko **Discord Role**, **Whitelist**, aur **30 din ka In-Game VIP Role** mil gaya hai!`);
    } catch (err) {
      console.error(err);
      return interaction.reply({ content: '❌ Approve karne mein error aaya. Check karo ki Bot ka role, Member role se **upar** ho.', ephemeral: true });
    }
  }
});
// STEP 4: ADMIN APPROVE BUTTON CLICK -> WHITELIST + IN-GAME ROLE + DISCORD ROLE + CLOSE BUTTON
  if (interaction.isButton() && interaction.customId.startsWith('approve_btn|')) {
    if (!interaction.member.permissions.has(PermissionsBitField.Flags.Administrator)) {
      return interaction.reply({ content: '❌ Ye button sirf Admins click kar sakte hain.', ephemeral: true });
    }

    const [, userId, mcName, amount] = interaction.customId.split('|');

    try {
      const target = await interaction.guild.members.fetch(userId);

      // 1. Discord Role do
      await target.roles.add(CONFIG.MEMBER_ROLE_ID);

      // 2. 30 din ka timer save karo
      const expiresAt = Date.now() + (30 * 24 * 60 * 60 * 1000);
      memberships[userId] = {
        guildId: interaction.guild.id,
        mcName: mcName,
        amount: amount,
        approvedBy: interaction.user.tag,
        expiresAt: expiresAt
      };
      saveData();

      // 3. Minecraft Server par Whitelist + VIP Role (DiscordSRV console channel)
      const mcChannel = interaction.guild.channels.cache.get(CONFIG.MC_CONSOLE_CHANNEL_ID);
      if (mcChannel) {
        mcChannel.send(`whitelist add ${mcName}`);
        mcChannel.send(`lp user ${mcName} parent addtemp vip 30d`);
      }

      // 4. Payment Log bhejo
      const logChannel = interaction.guild.channels.cache.get(CONFIG.LOG_CHANNEL_ID);
      if (logChannel) {
        const logEmbed = new EmbedBuilder()
          .setColor('#00FF00')
          .setTitle('🧾 New Membership Approved')
          .addFields(
            { name: 'Discord User', value: `${target} (${target.id})`, inline: true },
            { name: 'Minecraft IGN', value: `\`${mcName}\``, inline: true },
            { name: 'Amount', value: `₹${amount}`, inline: true },
            { name: 'Approved By', value: `${interaction.user}`, inline: true },
            { name: 'Expires On', value: `<t:${Math.floor(expiresAt / 1000)}:D>`, inline: true }
          )
          .setTimestamp();

        logChannel.send({ embeds: [logEmbed] });
      }

      // 5. Purane Approve button ko hata kar naya "Close Ticket" button lagao
      const closeBtn = new ButtonBuilder()
        .setCustomId('close_ticket_btn')
        .setLabel('Close Ticket')
        .setEmoji('🔒')
        .setStyle(ButtonStyle.Danger);

      const closeRow = new ActionRowBuilder().addComponents(closeBtn);

      await interaction.update({ components: [closeRow] });
      return interaction.followUp(`✅ **Approved!** ${target} (MC: \`${mcName}\`) ko **Discord Role**, **Whitelist**, aur **30 din ka In-Game VIP Role** mil gaya hai!`);
    } catch (err) {
      console.error(err);
      return interaction.reply({ content: '❌ Approve karne mein error aaya. Check karo ki Bot ka role, Member role se **upar** ho.', ephemeral: true });
    }
  }

  // STEP 5: CLOSE TICKET BUTTON CLICK -> 5 SECONDS MEIN CHANNEL DELETE
  if (interaction.isButton() && interaction.customId === 'close_ticket_btn') {
    if (!interaction.channel.name.startsWith('ticket-')) {
      return interaction.reply({ content: '❌ Ye button sirf ticket channel mein kaam karta hai.', ephemeral: true });
    }

    await interaction.reply('🔒 Ticket 5 seconds mein close ho raha hai...');

    setTimeout(() => {
      interaction.channel.delete().catch(() => {});
    }, 5000);
  }
});

client.login(process.env.TOKEN);
